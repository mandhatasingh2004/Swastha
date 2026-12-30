import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';

import 'package:flutter/services.dart' show MethodChannel;
import 'package:flutter/foundation.dart'
    show kIsWeb, defaultTargetPlatform, TargetPlatform;

Future<bool> openLink(Uri uri) async {
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
    return await const MethodChannel('swastha/external')
            .invokeMethod<bool>('open', uri.toString()) ??
        false;
  }
  return launchUrl(uri, mode: LaunchMode.externalApplication);
}

const ink = Color(0xff102f43),
    teal = Color(0xff007568),
    muted = Color(0xff546d79);
const gap = SizedBox(height: 18);
Text label(String s, [double size = 15, Color color = ink]) => Text(
  s,
  style: TextStyle(
    fontWeight: FontWeight.w700,
    fontSize: size,
    color: color,
    letterSpacing: -size * .025,
    height: 1.19,
  ),
);
void main() => runApp(Swastha());

class Swastha extends StatelessWidget {
  final Api api;
  Swastha({super.key, Api? service}) : api = service ?? Api();
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Swastha',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      colorScheme: ColorScheme.fromSeed(
        seedColor: teal,
        primary: teal,
        surface: Colors.white,
        onSurface: ink,
      ),
      scaffoldBackgroundColor: Colors.white,
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(64, 46),
          padding: const EdgeInsets.symmetric(horizontal: 21),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: const Color(0xfff3f7f8),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
      ),
    ),
    home: Home(api: api),
  );
}

class Home extends StatefulWidget {
  final Api api;
  const Home({super.key, required this.api});
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> {
  Data? me;
  String careType = '';
  List requests = [], alerts = [], threads = [];
  bool get desk =>
      role == 'coordinator' ||
      role == 'reception' ||
      role == 'clinic' ||
      (role == 'doctor' && me?['parent'] == null);
  List facilities = [], slots = [], team = [], visits = [], reviews = [];
  String page = 'Discover', error = '', query = '', city = '';
  bool busy = false;
  final search = TextEditingController(), location = TextEditingController();
  String get role => me?['kind'] ?? '';
  bool get provider => ['doctor', 'hospital', 'clinic'].contains(role);
  bool get reviewer => ['admin', 'hospital', 'clinic'].contains(role);
  bool get approved => me?['verified'] == true;
  @override
  void initState() {
    super.initState();
    refresh();
  }

  @override
  void dispose() {
    search.dispose();
    location.dispose();
    super.dispose();
  }

  void banner(String message) {
    if (mounted) {
      ScaffoldMessenger.of(context)
        ..clearSnackBars()
        ..showSnackBar(SnackBar(content: Text(message)));
    }
  }

  Future<void> run(Future<void> Function() fn) async {
    if (busy) return;
    setState(() {
      busy = true;
      error = '';
    });
    try {
      await fn();
    } catch (e) {
      error = e is String
          ? e
          : 'Could not reach Swastha. Check your connection and retry.';
      banner(error);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  List orders = [], totals = [];
  bool get handlesOrders =>
      ['patient', 'doctor', 'lab', 'pharmacy'].contains(role);
  bool get financeAccess =>
      approved &&
      !['patient', 'nurse', 'reception', 'coordinator'].contains(role) &&
      !(role == 'doctor' && me?['parent'] != null);

  Future<void> openPortal(String route) async {
    const site = String.fromEnvironment(
      'API_URL',
      defaultValue: 'https://swastha.up.railway.app',
    );
    if (!await openLink(Uri.parse('$site/#$route')))
      banner('Could not open browser');
  }

  Future<void> serviceGuide() async {
    final text = await ask('Service name only · no medical details');
    if (text == null || text.trim().isEmpty) return;
    await run(() async {
      final choices = await widget.api.call('guide', {'query': text}) as List;
      if (!mounted) return;
      if (choices.isEmpty) {
        banner('Try appointments, orders or reports.');
        return;
      }
      final choice = choices.first;
      final dest = <String, String>{
        'inbox': 'Inbox',
        'messages': 'Messages',
        'book': 'Find care',
        'find': 'Find care',
        'visits': 'Visits',
        'orders': 'Orders',
        'practice': 'Practice',
        'review': 'Review',
        'finance': 'Finance',
      }[choice['page']];
      if (await confirm('Service finder', 'Open ${choice["label"]}?')) {
        if (dest != null) {
          go(dest);
        } else {
          await openPortal(choice['page']);
        }
      }
    });
  }

  List<Widget> orderQueue() => [
    label('Tests and medicines', 26),
    gap,
    if (orders.isEmpty) const Text('No assigned requests yet.'),
    for (final q in orders)
      panel(
        '${q["kind"]} · ${q["state"]}',
        [
          q['patient'],
          q['patient_code'],
          q['details'],
          q['destination'],
          if (q['scheduled'] != null) date(q['scheduled']),
          q['result'],
          if (q['paid_at'] != null) 'Paid ₹${q["amount"]}',
        ].whereType<String>().join('\n'),
        [
          if (role == 'patient' && ['issued', 'declined'].contains(q['state']))
            for (final f in facilities.where((f) => f['kind'] == q['kind']))
              btn('Send to ${f["name"]}', () async {
                if (await confirm(
                  'Share request?',
                  'Send your name, instructions and any prescription PDF to ${f["name"]}?',
                )) {
                  await change('order', {
                    'action': 'send',
                    'id': q['id'],
                    'provider': f['id'],
                  });
                }
              }),
          if (role == q['kind'] && q['state'] == 'requested') ...[
            btn('Accept', () async {
              String? scheduled;
              if (role == 'lab') {
                final now = DateTime.now();
                final day = await showDatePicker(
                  context: context,
                  firstDate: now,
                  lastDate: now.add(const Duration(days: 365)),
                );
                if (day == null || !mounted) return;
                final time = await showTimePicker(
                  context: context,
                  initialTime: const TimeOfDay(hour: 10, minute: 0),
                  helpText: 'Choose :00 or :30',
                );
                if (time == null) return;
                scheduled = DateTime(
                  day.year,
                  day.month,
                  day.day,
                  time.hour,
                  time.minute,
                ).toUtc().toIso8601String();
              }
              await change('order', {
                'id': q['id'],
                'action': 'accepted',
                'scheduled': scheduled,
              });
            }),
            btn(
              'Decline',
              () => change('order', {'id': q['id'], 'action': 'declined'}),
            ),
          ],
          if (role == q['kind'] && q['state'] == 'accepted')
            btn('Complete', () async {
              final result = await ask('Result or fulfilment note');
              if (result != null) {
                await change('order', {
                  'id': q['id'],
                  'action': 'complete',
                  'result': result,
                });
              }
            }),
          if (role == q['kind'] &&
              q['state'] == 'complete' &&
              q['paid_at'] == null)
            btn('Record payment', () async {
              final amount = await ask(
                'Amount received in rupees',
                number: true,
              );
              if (amount != null) {
                await change('order', {
                  'id': q['id'],
                  'action': 'receipt',
                  'amount': int.tryParse(amount),
                });
              }
            }),
        ],
      ),
  ];

  Future<void> load() async {
    final call = widget.api.call;
    threads = [];
    alerts = [];
    me = null;
    team = [];
    visits = [];
    reviews = [];
    me = await call('me');
    facilities = [];
    slots = [];
    orders = [];
    totals = [];
    if (!approved) {
      page = 'Discover';
      return;
    }
    try {
      alerts = (await call('inbox'))['alerts'];
      if (role == 'patient' || role == 'doctor')
        threads = await call('threads');
    } catch (_) {
      alerts = [
        {'title': 'Inbox unavailable. Refresh to retry.'},
      ];
    }
    if (provider || role == 'patient') {
      final dir = await call('directory');
      facilities = dir['facilities'];
      slots = dir['slots'];
    }
    requests = [];
    if (role == 'patient' || desk || role == 'doctor')
      visits = await call('visits');
    if (role == 'patient' || desk) requests = await call('requests');
    if (provider) team = await call('team');
    if (reviewer) reviews = await call('review');
    if (handlesOrders) orders = await call('orders');
    if (financeAccess) totals = (await call('finance'))['rows'];
  }

  Future<void> refresh() => run(load);
  void go(String p) => setState(() => page = p);
  Future<void> change(String path, Data data, [String? dest]) => run(() async {
    await widget.api.call(path, data);
    if (dest != null) page = dest;
    await load();
    banner('Saved');
  });
  Future<bool> confirm(String title, String text) async =>
      await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(title),
          content: Text(text),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(c),
              child: const Text('Back'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(c, true),
              child: const Text('Confirm'),
            ),
          ],
        ),
      ) ??
      false;
  Future<void> info(String title, String content) => showDialog<void>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text(title),
      content: SingleChildScrollView(child: SelectableText(content)),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(c),
          child: const Text('Close'),
        ),
      ],
    ),
  );
  Future<void> auth([bool join = false]) async {
    final data = <String, dynamic>{'kind': 'patient'};
    final key = GlobalKey<FormState>();
    String message = '';
    bool saving = false;
    final ok = await showDialog<bool>(
      barrierDismissible: false,
      context: context,
      builder: (c) => StatefulBuilder(
        builder: (c, update) {
          Widget field(String k, String name) => Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: TextFormField(
              key: ValueKey(k),
              decoration: InputDecoration(labelText: name),
              obscureText: k == 'password',
              autocorrect: false,
              validator: (s) => k != 'code' && (s == null || s.trim().isEmpty)
                  ? 'Required'
                  : null,
              onSaved: (s) => data[k] = s,
            ),
          );
          return AlertDialog(
            title: Text(join ? 'Create account' : 'Welcome back'),
            content: SingleChildScrollView(
              child: SizedBox(
                width: 390,
                child: Form(
                  key: key,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (join) ...[
                        DropdownButtonFormField<String>(
                          isExpanded: true,
                          initialValue: data['kind'],
                          items:
                              [
                                    'patient',
                                    'doctor',
                                    'hospital',
                                    'clinic',
                                    'lab',
                                    'pharmacy',
                                  ]
                                  .map(
                                    (v) => DropdownMenuItem(
                                      value: v,
                                      child: Text(
                                        v == 'doctor'
                                            ? 'Doctor'
                                            : v.toUpperCase(),
                                      ),
                                    ),
                                  )
                                  .toList(),
                          onChanged: (v) => update(() => data['kind'] = v),
                        ),
                        gap,
                        field(
                          'name',
                          ['hospital', 'clinic'].contains(data['kind'])
                              ? 'Facility name'
                              : 'Full name',
                        ),
                        if (data['kind'] != 'patient') ...[
                          field('registration', 'Registration number'),
                          if (data['kind'] == 'doctor')
                            field('specialty', 'Specialty'),
                          field('city', 'Practice city'),
                          field('address', 'Public practice address'),
                          const Text(
                            'Your listing stays private until reviewed.',
                          ),
                          gap,
                        ],
                      ],
                      field('email', 'Email'),
                      field(
                        'password',
                        join ? 'Password · 12+ characters' : 'Password',
                      ),
                      if (!join)
                        field('code', 'Admin authenticator code (admin only)'),
                      if (message.isNotEmpty)
                        Text(
                          message,
                          style: const TextStyle(color: Colors.red),
                        ),
                      if (saving) const LinearProgressIndicator(),
                      TextButton(
                        onPressed: saving
                            ? null
                            : () => update(() {
                                join = !join;
                                message = '';
                              }),
                        child: Text(
                          join
                              ? 'Already registered? Sign in'
                              : 'New here? Create account',
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            actions: [
              TextButton(
                onPressed: saving ? null : () => Navigator.pop(c),
                child: const Text('Close'),
              ),
              FilledButton(
                onPressed: saving
                    ? null
                    : () async {
                        if (!key.currentState!.validate()) return;
                        key.currentState!.save();
                        update(() => saving = true);
                        try {
                          if (join) {
                            await widget.api.call('register', data);
                            if (c.mounted) {
                              update(() {
                                join = false;
                                saving = false;
                                message = 'Submitted for identity review. Sign in after approval.';
                              });
                            }
                            return;
                          }
                          await widget.api.call('login', {
                            'email': data['email'],
                            'password': data['password'],
                            'code': data['code'],
                          });
                          if (c.mounted) Navigator.pop(c, true);
                        } catch (e) {
                          if (c.mounted) {
                            update(() {
                              message = e is String
                                  ? e
                                  : 'Connection failed. Please try signing in.';
                              saving = false;
                            });
                          }
                        }
                      },
                child: Text(join ? 'Register' : 'Sign in'),
              ),
            ],
          );
        },
      ),
    );
    if (ok == true && mounted) {
      await refresh();
      if (mounted && me != null) {
        go(
          role == 'accounts'
              ? 'Finance'
              : role == 'coordinator' || role == 'reception'
              ? 'Visits'
              : role == 'nurse'
              ? 'Profile'
              : role == 'admin'
              ? 'Review'
              : role == 'head'
              ? 'Finance'
              : role == 'lab' || role == 'pharmacy'
              ? 'Orders'
              : provider
              ? 'Practice'
              : 'Discover',
        );
      }
    }
  }

  String date(dynamic value) {
    final d = DateTime.parse(value).toLocal();
    return '${d.day} ${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.month - 1]} ${d.year} · ${d.hour.toString().padLeft(2, "0")}:${d.minute.toString().padLeft(2, "0")}';
  }

  Widget panel(
    String title,
    String detail,
    List<Widget> actions, {
    IconData icon = Icons.local_hospital_outlined,
  }) => Container(
    width: double.infinity,
    margin: const EdgeInsets.only(bottom: 14),
    padding: const EdgeInsets.all(20),
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(20),
      border: Border.all(color: const Color(0xffd8e4e6)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Icon(icon, color: teal),
            const SizedBox(width: 12),
            Expanded(child: label(title, 19)),
          ],
        ),
        const SizedBox(height: 9),
        Text(detail, style: const TextStyle(color: muted, height: 1.6)),
        if (actions.isNotEmpty) ...[
          gap,
          Wrap(spacing: 10, runSpacing: 10, children: actions),
        ],
      ],
    ),
  );
  Widget btn(String title, VoidCallback fn) =>
      FilledButton.tonal(onPressed: fn, child: Text(title));
  void find(String s) {
    if (!approved) {
      auth();
      return;
    }
    search.text = s;
    setState(() {
      query = s;
      page = 'Find care';
    });
  }

  Widget hero(bool wide) => Container(
    height: wide ? 376 : 390,
    clipBehavior: Clip.antiAlias,
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(30),
      color: const Color(0xffd6ebf5),
    ),
    child: Stack(
      fit: StackFit.expand,
      children: [
        Image.asset(
          'assets/care.webp',
          fit: BoxFit.cover,
          alignment: Alignment.centerRight,
        ),
        DecoratedBox(
          decoration: BoxDecoration(
            gradient: LinearGradient(
              begin: wide ? Alignment.centerLeft : Alignment.bottomCenter,
              end: wide ? Alignment.centerRight : Alignment.topCenter,
              colors: const [
                Color(0xffd3ebf7),
                Color(0xf7d3ebf7),
                Color(0x00d3ebf7),
              ],
              stops: [0, wide ? 0.38 : .35, wide ? 0.68 : .78],
            ),
          ),
        ),
        Positioned(
          left: wide ? 44 : 22,
          bottom: wide ? 46 : 24,
          right: wide ? 340 : 16,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              label('SWASTHA   /   PATIENT CARE', 12, teal),
              gap,
              label('Find care that\nfits your life.', wide ? 52 : 34),
              gap,
              if (wide) ...[
                const Text(
                  'Choose a doctor, check fees and book a visit.',
                  style: TextStyle(fontSize: 16),
                ),
                gap,
              ],
              FilledButton.icon(
                onPressed: () => find(''),
                icon: const Icon(Icons.arrow_forward),
                iconAlignment: IconAlignment.end,
                label: const Text('Find a doctor'),
              ),
            ],
          ),
        ),
      ],
    ),
  );
  List<Widget> discover(bool wide) {
    final items = [
      'General medicine',
      'Dermatology',
      'Cardiology',
      'Dentistry',
      'Orthopaedics',
      'Paediatrics',
      'Neurology',
      'Ophthalmology',
      'Gynaecology',
    ];
    return [
      hero(wide),
      const SizedBox(height: 34),
      label('Browse by specialty', 24),
      gap,
      LayoutBuilder(
        builder: (c, b) => Wrap(
          spacing: 10,
          runSpacing: 12,
          children: [
            for (int i = 0; i < items.length; i++)
              SizedBox(
                width:
                    (b.maxWidth + 10) /
                        (b.maxWidth > 1040
                            ? 9
                            : b.maxWidth > 600
                            ? 5
                            : 3) -
                    10,
                child: InkWell(
                  borderRadius: BorderRadius.circular(16),
                  onTap: () => find(items[i]),
                  child: Column(
                    children: [
                      Image.asset('assets/$i.webp', height: 78),
                      Text(
                        items[i],
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontWeight: FontWeight.w600,
                          fontSize: 13,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
      const SizedBox(height: 36),
      label('Care on your terms', 24),
      gap,
      panel(
        'Your visits, in one place',
        'Track booking requests and control when your treating doctor can access your consultation note.',
        [
          btn(
            'My visits',
            () =>
                me == null ? auth() : go(role == 'admin' ? 'Review' : 'Visits'),
          ),
        ],
        icon: Icons.event_available,
      ),
      if (me == null)
        panel(
          'Run a practice?',
          'Register your hospital, clinic or independent practice for review.',
          [btn('Register a provider', () => auth(true))],
          icon: Icons.apartment,
        ),
    ];
  }

  List<Widget> results() {
    final cards = <Widget>[];
    for (final f in facilities) {
      if (role == 'patient' && f['kind'] != careType) continue;
      if (role == 'doctor' && !['clinic', 'hospital'].contains(f['kind']))
        continue;
      final times = List.of(f['doctors']);
      if (!f['city'].toString().toLowerCase().contains(
        city.trim().toLowerCase(),
      )) {
        continue;
      }
      bool match(String s) =>
          s.toLowerCase().contains(query.trim().toLowerCase());
      if (!match('${f["name"]} ${f["specialty"] ?? ""} ${f["kind"]}')) {
        times.removeWhere((s) => !match('${s["name"]} ${s["specialty"]}'));
        if (times.isEmpty) continue;
      }
      cards.add(
        panel(
          f['name'],
          '${f["specialty"] ?? f["kind"]}  ·  ${f["address"]}, ${f["city"]}${f["beds"] == null ? "" : "\n${f['beds']} beds reported available · ${date(f['updated'])}"}${times.isEmpty ? "\nNo doctors listed" : ""}',
          [
            btn(
              'Directions',
              () => openLink(
                Uri.https('www.google.com', '/maps/dir/', {
                  'api': '1',
                  'destination': '${f["address"]}, ${f["city"]}',
                }),
              ),
            ),
            if (role == 'patient')
              for (final s in times)
                if (s['fee'] == null)
                  Text('${s["name"]} · Fee pending')
                else
                  btn('${s["name"]} · ${s["department"] ?? s["specialty"]} · ₹${s["fee"]} · Request date', () async {
                    final now = DateTime.now().toUtc().add(
                      const Duration(hours: 5, minutes: 30),
                    );
                    final day = await showDatePicker(
                      context: context,
                      firstDate: now,
                      initialDate: now,
                      lastDate: now.add(const Duration(days: 90)),
                    );
                    if (day == null || !mounted) return;
                    final preferred = day.toIso8601String().substring(0, 10);
                    if (await confirm(
                      'Request a visit?',
                      '${s["name"]} · $preferred · ₹${s["fee"]}. Your provider will assign the time.',
                    )) {
                      await change('book', {
                        'doctor': s['id'],
                        'facility': f['id'],
                        'day': preferred,
                      }, 'Visits');
                    }
                  }),
            if (role == 'doctor' &&
                approved &&
                me?['parent'] == null &&
                ['clinic', 'hospital'].contains(f['kind']) &&
                !team.any((m) => m['id'] == f['id']))
              btn(
                'Apply to join',
                () => change('manage', {'action': 'apply', 'id': f['id']}),
              ),
          ],
        ),
      );
    }
    return [
      label('Find care', 30),
      if (role == 'patient')
        Wrap(
          spacing: 8,
          children: [
            for (final k in ['hospital', 'clinic', 'doctor'])
              ChoiceChip(
                label: Text('${k[0].toUpperCase()}${k.substring(1)}s'),
                selected: careType == k,
                onSelected: (_) => setState(() => careType = k),
              ),
            btn(
              'Nearby map search on web',
              () => openPortal(careType.isEmpty ? 'find' : 'find/$careType'),
            ),
          ],
        ),
      gap,
      TextField(
        controller: search,
        onChanged: (v) => setState(() => query = v),
        decoration: const InputDecoration(
          prefixIcon: Icon(Icons.search),
          hintText: 'Doctor, hospital or specialty',
        ),
      ),
      gap,
      TextField(
        controller: location,
        onChanged: (v) => setState(() => city = v),
        decoration: const InputDecoration(
          prefixIcon: Icon(Icons.place_outlined),
          hintText: 'City',
        ),
      ),
      gap,
      Text('${cards.length} practices · Request a date in India'),
      gap,
      ...cards,
      if (cards.isEmpty && (role != 'patient' || careType.isNotEmpty))
        panel(
          'No matching practices',
          'Try another city or specialty. Only approved providers appear here.',
          [
            btn('Clear filters', () {
              location.clear();
              city = '';
              find('');
            }),
          ],
        ),
    ];
  }

  Future<String?> ask(String title, {bool number = false}) async {
    String value = '';
    return showDialog<String>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(title),
        content: TextField(
          autofocus: true,
          maxLines: number ? 1 : 5,
          keyboardType: number ? TextInputType.number : TextInputType.multiline,
          onChanged: (s) => value = s,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(c),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(c, value),
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }

  Future<void> publish(Data m) async {
    final now = DateTime.now();
    final day = await showDatePicker(
      context: context,
      firstDate: now,
      lastDate: now.add(const Duration(days: 365)),
    );
    if (day == null || !mounted) return;
    final tm = await showTimePicker(
      context: context,
      initialTime: const TimeOfDay(hour: 10, minute: 0),
      helpText: 'Choose :00 or :30',
    );
    if (tm == null || !mounted) return;
    final t = DateTime(
      day.year,
      day.month,
      day.day,
      tm.hour,
      tm.minute,
    ).toUtc();
    if (t.minute % 30 != 0) {
      banner('Use a half-hour boundary.');
      return;
    }
    final fee = await ask('Consultation fee in ₹', number: true);
    if (fee != null) {
      await change('manage', {
        'action': 'publish',
        'id': m['id'],
        'doctor': m['doctor'],
        'fee': int.tryParse(fee),
        'starts': t.toIso8601String(),
      });
    }
  }

  List<Widget> practice() => [
    label('Practice management', 28),
    gap,
    if (role == 'hospital')
      btn('Hospital overview on web', () => openPortal('overview')),
    if (team.isEmpty)
      const Text(
        'No team members yet. Verified doctors can apply from Find care.',
      ),
    for (final m in team)
      panel(
        '${m["clinician"]} · ${m["specialty"]}',
        '${m["name"]} · ${m["active"] ? "Active" : "Application pending"}',
        [
          if (!m['active'] && role != 'doctor')
            btn(
              'Approve membership',
              () => change('manage', {
                'id': m['id'],
                'doctor': m['doctor'],
                'action': 'accept',
              }),
            ),
          if (m['active'] && m['id'] == me?['facility'])
            btn('Set consultation fee', () async {
              final amount = await ask(
                'Consultation fee in rupees',
                number: true,
              );
              if (amount != null)
                await change('manage', {
                  'action': 'price',
                  'id': m['id'],
                  'doctor': m['doctor'],
                  'fee': int.tryParse(amount),
                });
            }),
          if (role != 'hospital' && m['active'] && m['id'] == me?['facility'])
            btn('Add availability', () => publish(m)),
        ],
      ),
    gap,
    label('Published availability', 21),
    gap,
    for (final s in slots.where((s) => s['facility'] == me?['facility']))
      ListTile(
        title: Text(s['name']),
        subtitle: Text(date(s['starts'])),
        trailing: Text('₹${s["fee"]}'),
      ),
  ];
  List<Widget> appointments() => [
    label('Visits', 30),
    gap,
    if (role == 'reception')
      btn('Manage beds on web', () => openPortal('overview')),
    for (final q in requests)
      panel(
        '${q["doctor"]} · ${q["patient"]}',
        '${q["facility"]} · ${q["day"]} · ₹${q["fee"]} · ${q["state"]}',
        [
          if (q['state'] == 'pending' && desk)
            btn(
              'Assign time · ${q["suggested"] ?? "Choose time"} IST',
              () async {
                final t = await ask(
                  'Time in IST (HH:mm, on the hour or half hour)',
                );
                if (t != null)
                  await change('allocate', {
                    'id': q['id'],
                    'action': 'assigned',
                    'time': t,
                  });
              },
            ),
          if (q['state'] == 'pending')
            btn(desk ? 'Decline' : 'Cancel request', () async {
              if (await confirm('Close request?', q['day']))
                await change('allocate', {
                  'id': q['id'],
                  'action': desk ? 'declined' : 'cancelled',
                });
            }),
        ],
      ),
    if (visits.isEmpty && requests.isEmpty)
      panel('No visits yet', 'Requests and confirmations will appear here.', [
        if (role == 'patient') btn('Find care', () => find('')),
      ]),
    for (final v in visits)
      Builder(
        builder: (c) {
          final state = v['status'];
          Future<void> act(String action) =>
              change('visit', {'id': v['id'], 'action': action});
          return panel(
            '${v["patient"]} · ${v["doctor"]}',
            '${v["facility"]} · ₹${v["fee"]}\n${date(v["starts"])} · ${state.toString().toUpperCase()}',
            [
              if (role == 'patient' &&
                  ['requested', 'confirmed'].contains(state))
                btn('Cancel visit', () async {
                  if (await confirm(
                    'Cancel this visit?',
                    'The time will become available to other patients.',
                  )) {
                    await act('cancelled');
                  }
                }),
              if (state == 'requested' &&
                  (role != 'doctor' || v['ownPractice'] == true) &&
                  desk) ...[
                btn('Confirm visit', () => act('confirmed')),
                btn('Decline', () => act('declined')),
              ],
              if (role == 'doctor' && v['can_open'] == true)
                btn(
                  'Open patient on web',
                  () => openPortal('consult/${v["id"]}'),
                ),
              if (role == 'doctor' &&
                  v['can_open'] == true &&
                  (v['attendance'] == 'Checked in' ||
                      !DateTime.parse(v['starts']).isAfter(DateTime.now())))
                btn('Complete consultation', () async {
                  final note = await ask('Visit note');
                  if (note == null || note.trim().isEmpty || !mounted) return;
                  final prescription = await ask(
                    'Prescription · leave blank for none',
                  );
                  if (prescription == null || !mounted) return;
                  final tests = await ask('Lab tests · leave blank for none');
                  if (tests == null || !mounted) return;
                  if (await confirm(
                    'Finish and close access?',
                    [v['patient'], note, prescription, tests].join('\n'),
                  )) {
                    await change('visit', {
                      'action': 'completed',
                      'id': v['id'],
                      'note': note,
                      'prescription': prescription.trim(),
                      'tests': tests.trim(),
                    });
                  }
                }),
              if (state == 'completed' && role == 'patient')
                btn(
                  'Read note',
                  () => run(() async {
                    final r = await widget.api.call('visit', {
                      'id': v['id'],
                      'action': 'read',
                    });
                    if (mounted) await info('Visit note', r['note']);
                  }),
                ),
            ],
            icon: Icons.calendar_month,
          );
        },
      ),
  ];
  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= 880;
    final nav = [
      if (!approved || role == 'patient') 'Discover',
      if (role == 'patient') 'Find care',
      if (approved && (desk || role == 'doctor' || role == 'patient')) 'Visits',
      if (approved) 'Profile',
      if (approved) 'Inbox',
      if (approved && (role == 'doctor' || role == 'patient')) 'Messages',
      if (handlesOrders) 'Orders',
      if (financeAccess) 'Finance',
      if (provider) 'Practice',
      if (reviewer) 'Review',
    ];
    return Scaffold(
      body: SafeArea(
        child: Stack(
          children: [
            AbsorbPointer(
              absorbing: busy,
              child: Align(
                alignment: Alignment.topCenter,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 1210),
                  child: ListView(
                    key: ValueKey(page),
                    padding: EdgeInsets.symmetric(
                      horizontal: wide ? 36 : 16,
                      vertical: 16,
                    ),
                    children: [
                      Row(
                        children: [
                          const Icon(Icons.spa_rounded, color: teal, size: 30),
                          const SizedBox(width: 5),
                          label('Swastha', wide ? 25 : 20),
                          const Spacer(),
                          if (wide)
                            for (final n in nav)
                              TextButton(
                                onPressed: () => go(n),
                                child: label(n, 14, n == page ? teal : muted),
                              ),
                          if (wide) const Spacer(),
                          IconButton(
                            onPressed: refresh,
                            tooltip: 'Refresh',
                            icon: const Icon(Icons.refresh, size: 20),
                          ),
                          if (me == null) ...[
                            if (wide)
                              TextButton(
                                onPressed: () => auth(true),
                                child: const Text('Register'),
                              ),
                            FilledButton(
                              onPressed: () => auth(),
                              child: const Text('Sign in'),
                            ),
                          ] else
                            IconButton(
                              tooltip: 'Sign out',
                              icon: const Icon(Icons.logout),
                              onPressed: () => change('logout', {}, 'Discover'),
                            ),
                        ],
                      ),
                      if (!wide)
                        Wrap(
                          children: [
                            for (final n in nav)
                              TextButton(
                                onPressed: () => go(n),
                                child: label(n, 14, n == page ? teal : muted),
                              ),
                          ],
                        ),
                      if (me != null)
                        Text(
                          '${me!["name"]} · $role',
                          style: const TextStyle(color: muted),
                        ),
                      gap,
                      if (error.isNotEmpty)
                        Text(error, style: const TextStyle(color: Colors.red)),
                      if (provider && !approved)
                        panel(
                          'Review pending',
                          'Your practice is private. Refresh after approval.',
                          [],
                        ),
                      if (approved)
                        Wrap(
                          spacing: 8,
                          children: [
                            btn('Service finder', serviceGuide),
                            if (role == 'patient')
                              btn(
                                'Emergency 112',
                                () => openLink(Uri.parse('tel:112')),
                              ),
                            if (role == 'patient')
                              btn(
                                'Records on web',
                                () => openPortal('records'),
                              ),
                            if (role == 'hospital' || role == 'clinic')
                              btn(
                                'Manage staff on web',
                                () => openPortal('staff'),
                              ),
                            if (role == 'doctor' && me?['parent'] == null)
                              btn('Join practice', () => go('Find care')),
                          ],
                        ),
                      if (page == 'Inbox' && approved) ...[
                        label('Notifications', 26),
                        gap,
                        if (alerts.isEmpty) const Text('No updates yet.'),
                        for (final a in alerts)
                          if (a['archived'] != true)
                            panel(
                              a['title'],
                              a['created'] == null ? '' : date(a['created']),
                              [
                                if (a['id'] != null) ...[
                                  btn(
                                    a['seen'] == true
                                        ? 'Mark unread'
                                        : 'Mark read',
                                    () => change('inbox', {
                                      'id': a['id'],
                                      'action': a['seen'] == true
                                          ? 'unread'
                                          : 'read',
                                    }),
                                  ),
                                  btn(
                                    'Archive',
                                    () => change('inbox', {
                                      'id': a['id'],
                                      'action': 'archive',
                                    }),
                                  ),
                                ],
                              ],
                            ),
                        btn(
                          'All notifications and settings',
                          () => openPortal('inbox'),
                        ),
                      ] else if (page == 'Messages' && approved) ...[
                        label('Appointment messages', 26),
                        gap,
                        if (threads.isEmpty)
                          const Text(
                            'Conversations are available during confirmed visits.',
                          ),
                        for (final t in threads)
                          panel(
                            t['partner'],
                            "${date(t['starts'])} · ${t['unread']} unread",
                            [
                              btn(
                                'View messages',
                                () => openPortal("messages/${t['id']}"),
                              ),
                              btn('New message', () async {
                                final body = await ask(
                                  "Message to ${t['partner']}",
                                );
                                if (body != null &&
                                    body.trim().isNotEmpty &&
                                    await confirm('Send message?', body))
                                  await change('thread', {
                                    'id': t['id'],
                                    'body': body.trim(),
                                  });
                              }),
                            ],
                          ),
                      ] else if (page == 'Profile' && approved)
                        panel(me?['name'] ?? '', me?['patient_code'] ?? role, [
                          btn(
                            'Edit profile on web',
                            () => openPortal('profile'),
                          ),
                        ])
                      else if (page == 'Orders' && handlesOrders)
                        ...orderQueue()
                      else if (page == 'Finance' && financeAccess) ...[
                        for (final f in totals)
                          panel(
                            f['name'],
                            'Gross ₹${f["gross"]} · Commission ₹${num.parse(f["commission"].toString()) / 100} · ${f["receipts"]} receipts',
                            [],
                          ),
                      ] else if (page == 'Discover')
                        ...discover(wide)
                      else if (page == 'Find care')
                        ...results()
                      else if (page == 'Visits' && approved)
                        ...appointments()
                      else if (page == 'Practice' && provider && approved)
                        ...practice()
                      else if (page == 'Review' && reviewer) ...[
                        label(
                          role == 'admin'
                              ? 'Registration review'
                              : 'Staff review',
                          28,
                        ),
                        gap,
                        if (reviews.isEmpty)
                          const Text('No pending registrations.'),
                        for (final r in reviews)
                          panel(
                            r['name'],
                            [
                              r['email'],
                              r['kind'],
                              r['registration'],
                              r['specialty'],
                              r['address'],
                              r['city'],
                            ].whereType<String>().join(' · '),
                            [
                              btn('Approve account', () async {
                                if (await confirm(
                                  'Approve account?',
                                  'Confirm you verified identity, email ownership, and the applicable licence and address.',
                                )) {
                                  await change('verify', {
                                    'id': r['id'],
                                    'decision': 'approve',
                                    'checked': true,
                                  });
                                }
                              }),
                              btn('Decline', () async {
                                if (await confirm(
                                  'Decline this account?',
                                  r['email'],
                                )) {
                                  await change('verify', {
                                    'id': r['id'],
                                    'decision': 'reject',
                                    'checked': true,
                                  });
                                }
                              }),
                            ],
                          ),
                      ],
                      gap,
                      const Divider(),
                      Wrap(
                        children: [
                          TextButton(
                            onPressed: () => info(
                              'Privacy · draft',
                              'For evaluation with fictional data only. Account details, appointment activity, access logs are stored on this server. Approved practice addresses are public. Visit notes are limited to the patient and assigned doctor during a confirmed appointment. Contact the operator directly for removal. Retention and grievance procedures are pending review.',
                            ),
                            child: const Text('Privacy'),
                          ),
                          TextButton(
                            onPressed: () => info(
                              'Terms · draft',
                              'For evaluation only. Use fictional information. Booking requests require practice confirmation. No payment is collected here. This service cannot dispatch an ambulance or provide medical advice.',
                            ),
                            child: const Text('Terms'),
                          ),
                        ],
                      ),
                      const SizedBox(height: 95),
                    ],
                  ),
                ),
              ),
            ),
            if (busy) const LinearProgressIndicator(),
            Positioned(
              bottom: 14,
              right: 18,
              child: FilledButton.icon(
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xffa8273e),
                ),
                onPressed: () async {
                  if (await confirm(
                    'Emergency · India',
                    'Open your dialler for 112? Swastha does not dispatch an ambulance.',
                  )) {
                    try {
                      if (!await openLink(Uri.parse('tel:112'))) {
                        banner('Dial 112 from your phone.');
                      }
                    } catch (_) {
                      banner('Dial 112 from your phone.');
                    }
                  }
                },
                icon: const Icon(Icons.phone_in_talk_outlined, size: 18),
                label: const Text('Emergency · 112'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
