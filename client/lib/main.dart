import 'dart:convert';
import 'dart:math' as math;
import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, TargetPlatform;
import 'package:url_launcher/url_launcher.dart';

import 'api.dart';
part 'care.dart';
part 'support.dart';
part 'activity.dart';

const ink = Color(0xff102521),
    pine = Color(0xff104a3c),
    soft = Color(0xff62716b),
    paper = Color(0xfff5f7f3),
    mint = Color(0xffdff2e6),
    lime = Color(0xffc0fc3c),
    white = Colors.white,
    red = Color(0xffaa3735);
const device = MethodChannel('swastha/device');
const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const categories = {
  'hospital': 'Hospitals',
  'clinic': 'Clinics',
  'doctor': 'Doctors',
};
const specialties = [
  'General',
  'Skin',
  'Heart',
  'Dental',
  'Ortho',
  'Child',
  'Neuro',
  'Eye',
  'Women',
];
const terms = [
  'general|physician|family',
  'dermat|skin',
  'cardio|heart',
  'dent|oral',
  'ortho|joint',
  'pediat|paediat|child',
  'neuro',
  'ophthal|eye',
  'gyn|obstet',
];
String fmt(dynamic raw, {bool time = true}) {
  final d = DateTime.tryParse('$raw');
  if (d == null) return '';
  final t = time ? d.toUtc().add(const Duration(minutes: 330)) : d;
  return '${t.day} ${months[t.month - 1]} ${t.year}${time ? '  ·  ${(t.hour + 11) % 12 + 1}:${t.minute.toString().padLeft(2, "0")} ${t.hour < 12 ? "AM" : "PM"} IST' : ''}';
}

String join(List a) =>
    a.where((x) => x != null && '$x'.trim().isNotEmpty).join(' · ');
String initial(String name) =>
    name.trim().isEmpty ? 'S' : name.trim().characters.first.toUpperCase();
Text tx(
  String text, [
  double size = 15,
  Color color = ink,
  FontWeight weight = FontWeight.w700,
  int? lines,
]) => Text(
  text,
  maxLines: lines,
  overflow: lines == null ? null : TextOverflow.ellipsis,
  style: TextStyle(
    fontSize: size,
    color: color,
    fontWeight: weight,
    height: 1.26,
    letterSpacing: size > 24 ? -1.15 : -.25,
  ),
);
Widget sub(String s) => tx(s, 14, soft, FontWeight.w500);
Widget gap([double n = 16]) => SizedBox(height: n, width: n);
Widget box(
  Widget child, {
  Color color = white,
  double radius = 23,
  double pad = 18,
  VoidCallback? tap,
}) => Material(
  color: color,
  clipBehavior: Clip.antiAlias,
  borderRadius: BorderRadius.circular(radius),
  child: InkWell(
    onTap: tap,
    child: Padding(padding: EdgeInsets.all(pad), child: child),
  ),
);
Widget stack(List<Widget> children) => Column(
  crossAxisAlignment: CrossAxisAlignment.start,
  mainAxisSize: MainAxisSize.min,
  children: children,
);
Widget chip(String label, {Color color = mint}) =>
    box(tx(label, 12, pine), color: color, pad: 9, radius: 14);
Widget action(
  String label,
  VoidCallback? onTap, {
  IconData? icon,
  Color color = lime,
  Color text = ink,
}) => SizedBox(
  width: double.infinity,
  child: FilledButton(
    onPressed: onTap,
    style: FilledButton.styleFrom(
      backgroundColor: color,
      foregroundColor: text,
      minimumSize: const Size(0, 54),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(17)),
    ),
    child: Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Flexible(child: tx(label, 16, text)),
        if (icon != null) ...[gap(10), Icon(icon, size: 20)],
      ],
    ),
  ),
);
Widget circle(
  IconData icon,
  String label,
  VoidCallback tap, {
  Color bg = white,
  Color fg = ink,
}) => IconButton.filled(
  tooltip: label,
  onPressed: tap,
  style: IconButton.styleFrom(
    backgroundColor: bg,
    foregroundColor: fg,
    minimumSize: const Size(46, 46),
  ),
  icon: Icon(icon, size: 23),
);
Widget rowItem(
  IconData icon,
  String label,
  String desc,
  VoidCallback tap, {
  Color color = mint,
}) => box(
  Row(
    children: [
      CircleAvatar(
        backgroundColor: color,
        foregroundColor: pine,
        radius: 23,
        child: Icon(icon),
      ),
      gap(13),
      Expanded(
        child: stack([
          tx(label, 16),
          if (desc.isNotEmpty) ...[gap(4), sub(desc)],
        ]),
      ),
      gap(6),
      const Icon(Icons.chevron_right_rounded, color: soft),
    ],
  ),
  tap: tap,
  pad: 15,
);
Widget section(String text, [Widget? end]) => Padding(
  padding: const EdgeInsets.only(top: 23, bottom: 13),
  child: Row(
    children: [
      Expanded(child: tx(text, 21)),
      ?end,
    ],
  ),
);
Widget empty(IconData icon, String title, String detail) => box(
  Row(
    children: [
      Icon(icon, size: 34, color: pine),
      gap(),
      Expanded(child: stack([tx(title, 16), gap(5), sub(detail)])),
    ],
  ),
);
String message(Object e) => e is PlatformException
    ? e.message ?? 'Device action failed'
    : e is String || e is MissingEndpoint
    ? e.toString()
    : 'Please refresh and try again.';
void toast(BuildContext c, String s) {
  if (c.mounted) {
    ScaffoldMessenger.of(c)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(content: Text(s), behavior: SnackBarBehavior.floating),
      );
  }
}

Future<void> open(BuildContext context, String uri) async {
  try {
    final ok = defaultTargetPlatform == TargetPlatform.android
        ? await device.invokeMethod<bool>('open', uri)
        : await launchUrl(Uri.parse(uri), mode: LaunchMode.externalApplication);
    if (ok != true) throw 'No compatible app found.';
  } catch (e) {
    if (context.mounted) toast(context, message(e));
  }
}

Future<T?> push<T>(BuildContext c, Widget screen) =>
    Navigator.push<T>(c, MaterialPageRoute(builder: (_) => screen));
Future<bool> confirm(
  BuildContext c,
  String title,
  String detail,
  String yes,
) async =>
    await showDialog<bool>(
      context: c,
      builder: (d) => AlertDialog(
        title: tx(title, 22),
        content: Text(detail),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(d),
            child: const Text('Back'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(d, true),
            child: Text(yes),
          ),
        ],
      ),
    ) ??
    false;
Future<String?> prompt(BuildContext c, String label, {int max = 100}) async {
  String value = '';
  return showDialog<String>(
    context: c,
    builder: (d) => AlertDialog(
      title: tx(label, 20),
      content: TextField(
        autofocus: true,
        maxLines: 3,
        minLines: 1,
        maxLength: max,
        onChanged: (s) => value = s.trim(),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(d),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () {
            if (value.isNotEmpty) Navigator.pop(d, value);
          },
          child: const Text('Continue'),
        ),
      ],
    ),
  );
}

Widget feed(List<Widget> items, {Future<void> Function()? refresh}) {
  final list = ListView(
    padding: const EdgeInsets.fromLTRB(19, 10, 19, 32),
    physics: const AlwaysScrollableScrollPhysics(),
    children: items,
  );
  return refresh == null
      ? list
      : RefreshIndicator(onRefresh: refresh, child: list);
}

Widget page(String title, Widget body, {List<Widget>? actions}) => Scaffold(
  appBar: AppBar(title: tx(title, 20), actions: actions),
  body: SafeArea(child: body),
);

void main() => runApp(Swastha());

class Swastha extends StatefulWidget {
  final Api api;
  Swastha({super.key, Api? service}) : api = service ?? Api();
  @override
  State<Swastha> createState() => _Root();
}

class _Root extends State<Swastha> {
  Data? user;
  final nav = GlobalKey<NavigatorState>();
  void reset() {
    if (!mounted) return;
    nav.currentState?.popUntil((r) => r.isFirst);
    setState(() => user = null);
  }

  @override
  void initState() {
    super.initState();
    widget.api.expired = reset;
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
    navigatorKey: nav,
    debugShowCheckedModeBanner: false,
    title: 'Swastha Care',
    theme: ThemeData(
      useMaterial3: true,
      fontFamily: 'Manrope',
      scaffoldBackgroundColor: paper,
      colorScheme: ColorScheme.fromSeed(
        seedColor: pine,
        primary: pine,
        surface: paper,
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: paper,
        scrolledUnderElevation: 0,
        centerTitle: false,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: white,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 17,
          vertical: 17,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(17),
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(17),
          borderSide: const BorderSide(color: pine, width: 1.5),
        ),
      ),
    ),
    home: user == null
        ? Welcome(widget.api, (u) => setState(() => user = u))
        : Patient(widget.api, user!, reset),
  );
}

class Welcome extends StatefulWidget {
  final Api api;
  final ValueChanged<Data> done;
  const Welcome(this.api, this.done, {super.key});
  @override
  State<Welcome> createState() => _Welcome();
}

class _Welcome extends State<Welcome> {
  bool busy = false, create = false, show = false, agree = false;
  String error = '';
  final name = TextEditingController(),
      email = TextEditingController(),
      password = TextEditingController();
  @override
  void dispose() {
    name.dispose();
    email.dispose();
    password.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    if (busy) return;
    FocusScope.of(context).unfocus();
    setState(() {
      busy = true;
      error = '';
    });
    try {
      final e = email.text.trim(), p = password.text;
      if (!e.contains('@') || p.isEmpty) throw 'Enter your email and password.';
      if (create) {
        if (name.text.trim().isEmpty || p.length < 12 || !agree) throw 'Enter your name, use 12+ characters for the password and accept the terms.';
        await widget.api.call('register', {
          'name': name.text.trim(),
          'email': e,
          'password': p,
          'kind': 'patient',
          'accept': true,
        });
        if (!mounted) return;
        password.clear();
        create = false;
        show = false;
        error = 'Submitted for identity review. Sign in once approved.';
      } else {
        final user = await widget.api.signIn(e, p);
        if (mounted) widget.done(user);
      }
    } catch (e) {
      error = message(e);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    backgroundColor: ink,
    body: SafeArea(
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 550),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(22, 16, 22, 24),
            children: [
              Row(
                children: [
                  const Mark(),
                  gap(10),
                  tx('Swastha', 24, white),
                  const Spacer(),
                  tx('PATIENT', 11, lime),
                ],
              ),
              gap(20),
              if (!create) ...[
                ClipRRect(
                  borderRadius: BorderRadius.circular(28),
                  child: Stack(
                    children: [
                      SizedBox(
                        width: double.infinity,
                        height: (MediaQuery.sizeOf(c).height * .30)
                            .clamp(185, 300)
                            .toDouble(),
                        child: Image.asset(
                          'assets/care.webp',
                          fit: BoxFit.cover,
                          alignment: const Alignment(.55, 0),
                        ),
                      ),
                      const Positioned.fill(
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            gradient: LinearGradient(
                              begin: Alignment.topCenter,
                              end: Alignment.bottomCenter,
                              colors: [Colors.transparent, Color(0xe8002017)],
                              stops: [.35, 1],
                            ),
                          ),
                        ),
                      ),
                      Positioned(
                        bottom: 18,
                        left: 20,
                        child: tx(
                          'Your care,\nin one place.',
                          31,
                          white,
                          FontWeight.w800,
                        ),
                      ),
                    ],
                  ),
                ),
                gap(24),
              ],
              tx(create ? 'Create patient account' : 'Welcome back', 25, white),
              gap(14),
              if (create) ...[
                TextField(
                  controller: name,
                  decoration: const InputDecoration(hintText: 'Full name'),
                  textCapitalization: TextCapitalization.words,
                ),
                gap(12),
              ],
              TextField(
                controller: email,
                keyboardType: TextInputType.emailAddress,
                autocorrect: false,
                decoration: const InputDecoration(
                  hintText: 'Email address',
                  prefixIcon: Icon(Icons.alternate_email_rounded),
                ),
              ),
              gap(12),
              TextField(
                controller: password,
                obscureText: !show,
                enableSuggestions: false,
                autocorrect: false,
                onSubmitted: (_) => submit(),
                decoration: InputDecoration(
                  hintText: create ? 'Password · 12+ characters' : 'Password',
                  prefixIcon: const Icon(Icons.lock_outline_rounded),
                  suffixIcon: IconButton(
                    tooltip: show ? 'Hide password' : 'Show password',
                    onPressed: () => setState(() => show = !show),
                    icon: Icon(
                      show
                          ? Icons.visibility_off_outlined
                          : Icons.visibility_outlined,
                    ),
                  ),
                ),
              ),
              if (create) ...[
                gap(8),
                Wrap(
                  children: [
                    for (final item in ['Terms', 'Privacy'])
                      TextButton(
                        onPressed: () =>
                            open(c, '$origin/#${item.toLowerCase()}'),
                        child: tx(item, 14, lime),
                      ),
                  ],
                ),
                Row(
                  children: [
                    Checkbox(
                      side: const BorderSide(color: white),
                      value: agree,
                      activeColor: lime,
                      checkColor: ink,
                      onChanged: (v) => setState(() => agree = v!),
                    ),
                    Expanded(
                      child: tx(
                        'I accept the terms and have read the privacy notice.',
                        13,
                        white,
                      ),
                    ),
                  ],
                ),
              ],
              if (error != '') ...[
                gap(12),
                tx(
                  error,
                  14,
                  error.startsWith('Submitted')
                      ? lime
                      : const Color(0xffffc2be),
                ),
              ],
              gap(18),
              action(
                busy
                    ? 'Please wait…'
                    : create
                    ? 'Register'
                    : 'Sign in',
                busy ? null : submit,
                icon: Icons.arrow_forward_rounded,
              ),
              TextButton(
                onPressed: busy
                    ? null
                    : () => setState(() {
                        create = !create;
                        show = false;
                        password.clear();
                        error = '';
                      }),
                child: tx(
                  create
                      ? 'Already registered? Sign in'
                      : 'New here? Create patient account',
                  14,
                  white,
                ),
              ),
            ],
          ),
        ),
      ),
    ),
  );
}

class Mark extends StatelessWidget {
  const Mark({super.key});
  @override
  Widget build(BuildContext c) => Transform.rotate(
    angle: -.21,
    child: Stack(
      alignment: Alignment.center,
      children: [
        for (final w in [true, false])
          Container(
            width: w ? 29 : 11,
            height: w ? 11 : 29,
            decoration: BoxDecoration(
              color: lime,
              borderRadius: BorderRadius.circular(3),
            ),
          ),
      ],
    ),
  );
}

class Patient extends StatefulWidget {
  final Api api;
  final Data me;
  final VoidCallback reset;
  const Patient(this.api, this.me, this.reset, {super.key});
  @override
  State<Patient> createState() => Hub();
}

class Hub extends State<Patient> {
  Api get api => widget.api;
  Data get me => widget.me;
  int tab = 0;
  final cache = <String, dynamic>{};
  final failures = <String, String>{};
  final pending = <String>{};
  final unavailable = <String>{};
  Data get profile => cache['profile'] ?? {};
  List list(String key) => cache[key] ?? [];
  List get providers => cache['directory']?['facilities'] ?? [];
  List get next =>
      list('visits')
          .where(
            (v) =>
                v['status'] == 'confirmed' &&
                v['attendance'] != 'Seen' &&
                DateTime.parse(v['starts'])
                    .add(const Duration(minutes: 30))
                    .isAfter(DateTime.now()),
          )
          .toList()
        ..sort((a, b) => a['starts'].compareTo(b['starts']));
  List get requests =>
      list('requests').where((r) => r['state'] == 'pending').toList();
  String get name => profile['preferred'] ?? me['name'];
  static const sources = [
    ['profile', 'visits', 'requests', 'inbox'],
    ['directory', 'saved'],
    ['visits', 'requests'],
    ['records'],
    ['profile', 'orders'],
  ];
  @override
  void initState() {
    super.initState();
    reload(sources.first);
    checkVersion();
    updates = Timer.periodic(const Duration(seconds: 25), (_) => poll());
  }

  Timer? updates;
  Data? release;
  bool checking = false;
  Future<void> checkVersion([bool manual = false]) async {
    if (checking || defaultTargetPlatform != TargetPlatform.android) return;
    checking = true;
    try {
      final installed = await device.invokeMethod<int>('version');
      final data = await api.call('mobile/release');
      if (!mounted || installed == null) return;
      setState(() => release = data['versionCode'] > installed ? data : null);
      if (manual && release == null) {
        toast(context, 'Up to date · Build $installed');
      }
    } catch (_) {
      if (mounted && manual) {
        toast(context, 'Unable to check for updates. Try again later.');
      }
    } finally {
      checking = false;
    }
  }

  Future<void> install() async {
    final next = release;
    if (next == null) return;
    if (!await confirm(
          context,
          'Update to ${next["versionName"]}?',
          next['notes'],
          'Update',
        ) ||
        !mounted) {
      return;
    }
    await run(() async {
      toast(context, 'Downloading and checking update…');
      final started = await device.invokeMethod<bool>('update', next['sha256']);
      if (mounted && started != true) {
        toast(
          context,
          'Allow installs from Swastha Care, then tap Update again.',
        );
      }
    });
  }

  @override
  void dispose() {
    updates?.cancel();
    super.dispose();
  }

  bool polling = false;
  Future<void> poll() async {
    if (polling ||
        !mounted ||
        WidgetsBinding.instance.lifecycleState != AppLifecycleState.resumed) {
      return;
    }
    polling = true;
    try {
      final info = await api.call('updates');
      if (!mounted) return;
      final latest = info['latest'];
      final alerts = cache['inbox']?['alerts'] as List? ?? [];
      final unread = alerts.where((x) => !x['seen'] && !x['archived']);
      final fresh = latest != null && !alerts.any((x) => x['id'] == latest);
      if (fresh || unread.length != info['unread']) {
        await reload([
          'inbox',
          if (fresh) ...['visits', 'requests'],
        ]);
        if (mounted && fresh && !failures.containsKey('inbox')) {
          toast(context, info['title']);
        }
      }
    } catch (_) {
    } finally {
      polling = false;
    }
  }

  Future<void> reload(Iterable<String> keys) async {
    await Future.wait(
      keys.map((k) async {
        if (!pending.add(k)) return;
        failures.remove(k);
        try {
          cache[k] = await api.call(k);
          unavailable.remove(k);
        } on MissingEndpoint {
          unavailable.add(k);
        } catch (e) {
          failures[k] = message(e);
        } finally {
          pending.remove(k);
          if (mounted) setState(() {});
        }
      }),
    );
  }

  void go(int i) {
    setState(() => tab = i);
    reload(sources[i].where((k) => i != 0 || !cache.containsKey(k)));
  }

  Future<void> show(Widget w) async {
    await push(context, w);
    if (mounted) setState(() {});
  }

  void find([String kind = '', int? spec]) => show(Directory(this, kind, spec));
  void orders([String kind = '']) => show(Orders(this, kind));
  void inbox() => show(Notifications(this));
  void assistant() => show(Guide(this));
  void chat() => show(Conversations(this));
  bool working = false;
  Future<bool> run(Future<void> Function() fn) async {
    if (working) return false;
    setState(() => working = true);
    try {
      await fn();
      return true;
    } catch (e) {
      if (mounted) toast(context, message(e));
      return false;
    } finally {
      if (mounted) setState(() => working = false);
    }
  }

  Widget status(List<String> keys) {
    final broken = keys.where(failures.containsKey);
    if (broken.isNotEmpty) {
      return rowItem(
        Icons.refresh,
        'Tap to retry',
        failures[broken.first]!,
        () => reload(keys),
      );
    }
    if (keys.any(pending.contains)) {
      return const LinearProgressIndicator(minHeight: 2);
    }
    return const SizedBox.shrink();
  }

  Widget photoCard(int i, double w) {
    final key = categories.keys.elementAt(i);
    return SizedBox(
      width: w,
      child: box(
        stack([
          AspectRatio(
            aspectRatio: 1.12,
            child: ClipRect(
              child: Align(
                alignment: Alignment(i - 1.0, 0),
                widthFactor: 1 / 3,
                child: OverflowBox(
                  maxWidth: w * 3,
                  minWidth: w * 3,
                  alignment: Alignment(i - 1.0, 0),
                  child: Image.asset(
                    'assets/categories.webp',
                    width: w * 3,
                    fit: BoxFit.cover,
                    cacheWidth: 1080,
                  ),
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 5),
            child: Center(child: FittedBox(child: tx(categories[key]!, 14))),
          ),
        ]),
        pad: 0,
        radius: 19,
        tap: () => find(key),
      ),
    );
  }

  Widget hero() {
    final upcoming = next;
    final v = upcoming.isNotEmpty ? upcoming.first : requests.firstOrNull;
    final confirmed = upcoming.isNotEmpty;
    return box(
      Stack(
        children: [
          Positioned(
            right: -35,
            bottom: -34,
            child: Transform.rotate(
              angle: .1,
              child: Image.asset('assets/still.webp', width: 175),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 20, 93, 19),
            child: stack([
              Row(
                children: [
                  const Icon(
                    Icons.calendar_month_rounded,
                    size: 16,
                    color: lime,
                  ),
                  gap(7),
                  Flexible(
                    child: tx(
                      v == null
                          ? 'YOUR NEXT VISIT'
                          : confirmed
                          ? 'CONFIRMED'
                          : 'DATE REQUESTED',
                      11,
                      lime,
                    ),
                  ),
                ],
              ),
              gap(13),
              tx(
                v == null ? 'Ready to find\nyour doctor?' : v['doctor'],
                23,
                white,
                FontWeight.w800,
                2,
              ),
              gap(5),
              if (v != null)
                tx(
                  confirmed ? fmt(v['starts']) : fmt(v['day'], time: false),
                  13,
                  white,
                ),
              gap(10),
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Flexible(
                    child: tx(
                      v == null ? 'Explore care' : 'See appointments',
                      14,
                      lime,
                    ),
                  ),
                  gap(7),
                  const Icon(
                    Icons.arrow_forward_rounded,
                    color: lime,
                    size: 17,
                  ),
                ],
              ),
            ]),
          ),
        ],
      ),
      color: ink,
      pad: 0,
      radius: 26,
      tap: () => v == null ? find() : go(2),
    );
  }

  Widget home() {
    final unread = (cache['inbox']?['alerts'] as List? ?? [])
        .where((a) => !a['seen'] && !a['archived'])
        .length;
    return feed([
      if (release != null) ...[
        action(
          'Update Swastha Care · ${release!["versionName"]}',
          working ? null : install,
        ),
        gap(),
      ],
      Row(
        children: [
          GestureDetector(
            onTap: () => go(4),
            child: CircleAvatar(
              radius: 23,
              backgroundColor: pine,
              child: tx(initial(name), 20, lime),
            ),
          ),
          gap(12),
          Expanded(
            child: stack([
              tx(
                'Hello, ${name.split(' ').first}',
                22,
                ink,
                FontWeight.w800,
                1,
              ),
              tx(
                profile['city'] ?? 'Swastha Care',
                13,
                soft,
                FontWeight.w600,
                1,
              ),
            ]),
          ),
          Badge(
            isLabelVisible: unread > 0,
            label: Text('$unread'),
            child: circle(Icons.notifications_none_rounded, 'Updates', inbox),
          ),
          gap(7),
          circle(Icons.chat_bubble_outline_rounded, 'Messages', chat),
        ],
      ),
      gap(22),
      box(
        Row(
          children: [
            const Icon(Icons.search_rounded, size: 25),
            gap(10),
            Expanded(
              child: tx(
                'Doctors, hospitals, specialities',
                14,
                soft,
                FontWeight.w500,
              ),
            ),
            const Icon(Icons.tune_rounded, size: 20),
          ],
        ),
        pad: 16,
        tap: () => find(),
      ),
      gap(17),
      hero(),
      section(
        'Find care',
        TextButton(onPressed: () => go(1), child: tx('See all', 14, pine)),
      ),
      LayoutBuilder(
        builder: (_, b) => Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            for (int i = 0; i < 3; i++) photoCard(i, (b.maxWidth - 20) / 3),
          ],
        ),
      ),
      section('Explore by speciality'),
      SizedBox(
        height: 99,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          itemCount: 9,
          separatorBuilder: (_, _) => gap(12),
          itemBuilder: (_, i) => GestureDetector(
            onTap: () => find('', i),
            child: Column(
              children: [
                Container(
                  width: 68,
                  height: 68,
                  padding: const EdgeInsets.all(3),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: const Color(0xff94bd75),
                      width: 1.6,
                    ),
                  ),
                  child: CircleAvatar(
                    backgroundColor: white,
                    child: ClipOval(
                      child: Image.asset('assets/$i.webp', width: 56),
                    ),
                  ),
                ),
                gap(7),
                tx(specialties[i], 12),
              ],
            ),
          ),
        ),
      ),
      section('Care services'),
      for (final item in [
        (
          Icons.science_outlined,
          'Lab tests',
          'Book a recommended test',
          () => orders('lab'),
        ),
        (
          Icons.medication_outlined,
          'Medicines',
          'Order from a prescription',
          () => orders('pharmacy'),
        ),
        (
          Icons.auto_awesome_outlined,
          'Care assistant',
          'Get help finding a service',
          assistant,
        ),
        (
          Icons.emergency_outlined,
          'Emergency',
          'Open the 112 dialler',
          () => open(context, 'tel:112'),
        ),
      ]) ...[rowItem(item.$1, item.$2, item.$3, item.$4), gap(9)],
    ], refresh: () => reload(sources[0]));
  }

  @override
  Widget build(BuildContext c) {
    final titles = ['Home', 'Explore', 'Visits', 'Records', 'Profile'];
    final icons = [
      Icons.home_rounded,
      Icons.search_rounded,
      Icons.calendar_month_rounded,
      Icons.folder_open_rounded,
      Icons.person_rounded,
    ];
    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 640),
            child: Column(
              children: [
                status(sources[tab]),
                if (working) const LinearProgressIndicator(minHeight: 2),
                Expanded(
                  child: AnimatedSwitcher(
                    duration: const Duration(milliseconds: 220),
                    child: KeyedSubtree(
                      key: ValueKey(tab),
                      child: switch (tab) {
                        0 => home(),
                        1 => Directory(this, '', null, embedded: true),
                        2 => visitsView(this),
                        3 => recordsView(this),
                        _ => profileView(this),
                      },
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
      bottomNavigationBar: Material(
        color: white,
        child: SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
            child: Row(
              children: [
                for (int i = 0; i < 5; i++)
                  Expanded(
                    child: Semantics(
                      selected: i == tab,
                      button: true,
                      child: InkWell(
                        onTap: () => go(i),
                        borderRadius: BorderRadius.circular(20),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            AnimatedContainer(
                              duration: const Duration(milliseconds: 190),
                              width: 54,
                              height: 34,
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(21),
                                color: i == tab ? lime : Colors.transparent,
                              ),
                              child: Icon(
                                icons[i],
                                color: i == tab ? ink : soft,
                                size: 25,
                              ),
                            ),
                            gap(3),
                            tx(titles[i], 11, i == tab ? ink : soft),
                          ],
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
