part of 'main.dart';

Future<void> pdf(Hub h, String kind, String id) async {
  await h.run(() async {
    final res = await h.api.request('records/$kind/$id');
    if (!res.headers['content-type'].toString().startsWith('application/pdf')) {
      throw 'This document could not be opened.';
    }
    final ok = await device.invokeMethod<bool>('save', res.bodyBytes);
    if (ok == true && h.mounted) toast(h.context, 'PDF exported.');
  });
}

Widget visitsView(Hub h) {
  final active = h.next;
  final waiting = h.requests;
  final rest = h.list('visits').where((x) => !active.contains(x)).toList();
  return feed([
    gap(6),
    tx('My visits', 29),
    gap(8),
    sub('Choose a date. Your provider confirms the time.'),
    gap(),
    action('Find a doctor', () => h.find(), icon: Icons.add_rounded),
    if (active.isEmpty && waiting.isEmpty) ...[
      gap(),
      empty(
        Icons.calendar_today,
        'No upcoming visits',
        'Confirmed visits and pending requests appear here.',
      ),
    ],
    for (final group in [
      ('Coming up', active),
      ('Awaiting confirmation', waiting),
      (
        'History',
        [...rest, ...h.list('requests').where((x) => x['state'] != 'pending')],
      ),
    ])
      if (group.$2.isNotEmpty) ...[
        section(group.$1),
        for (final v in group.$2) ...[
          box(
            stack([
              chip(
                (v['attendance'] == 'Seen' ? 'Seen' : v['status'] ?? v['state'])
                    .toString()
                    .toUpperCase(),
              ),
              gap(12),
              tx(v['doctor'], 20),
              gap(4),
              sub(v['facility']),
              gap(10),
              tx(
                join([
                  v['day'] == null
                      ? fmt(v['starts'])
                      : fmt(v['day'], time: false),
                  '₹${v['fee']}',
                ]),
                14,
                pine,
              ),
              if (waiting.contains(v) || active.contains(v)) ...[
                gap(8),
                Wrap(
                  children: [
                    if (active.contains(v) && !h.unavailable.contains('inbox'))
                      TextButton(
                        onPressed: () =>
                            h.show(Thread(h, v['id'], v['doctor'])),
                        child: const Text('Message doctor'),
                      ),
                    TextButton(
                      onPressed: () async {
                        if (await confirm(
                          h.context,
                          'Cancel this visit?',
                          v['doctor'],
                          'Yes, cancel',
                        )) {
                          await h.run(() async {
                            await h.api.call(
                              v['day'] == null ? 'visit' : 'allocate',
                              {'id': v['id'], 'action': 'cancelled'},
                            );
                            await h.reload(Hub.sources[2]);
                          });
                        }
                      },
                      child: tx('Cancel', 14, red),
                    ),
                  ],
                ),
              ],
              if (v['status'] == 'completed')
                Wrap(
                  children: [
                    if (v['has_note'] != false)
                      TextButton(
                        onPressed: () => pdf(h, 'visit', v['id']),
                        child: const Text('Visit PDF'),
                      ),
                    if (v['paid'] == true)
                      TextButton(
                        onPressed: () => pdf(h, 'receipt', v['id']),
                        child: const Text('Receipt'),
                      )
                    else if (v['online'] == true)
                      TextButton(
                        onPressed: () => h.run(() async {
                          final p = await h.api.call('checkout', {
                            'id': v['id'],
                          });
                          if (!h.mounted) return;
                          if (p['url'] != null) {
                            await open(h.context, p['url']);
                          } else {
                            toast(
                              h.context,
                              p['paid'] == true
                                  ? 'Payment received'
                                  : 'Payment status · ${p["state"]}',
                            );
                          }
                          await h.reload(['visits']);
                        }),
                        child: Text(
                          v['checkout'] == true
                              ? 'Check payment'
                              : 'Pay online',
                        ),
                      ),
                    if (!h.unavailable.contains('inbox'))
                      TextButton(
                        onPressed: () async {
                          final rating = await showModalBottomSheet<int>(
                            context: h.context,
                            builder: (c) => SafeArea(
                              child: Padding(
                                padding: const EdgeInsets.all(20),
                                child: stack([
                                  tx('Rate your visit', 21),
                                  gap(),
                                  Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceEvenly,
                                    children: [
                                      for (int i = 1; i <= 5; i++)
                                        IconButton(
                                          tooltip: '$i stars',
                                          onPressed: () => Navigator.pop(c, i),
                                          icon: Icon(
                                            i <= (v['rating'] ?? 0)
                                                ? Icons.star
                                                : Icons.star_outline,
                                            size: 32,
                                          ),
                                        ),
                                    ],
                                  ),
                                ]),
                              ),
                            ),
                          );
                          if (rating != null) {
                            await h.run(() async {
                              await h.api.call('feedback', {
                                'id': v['id'],
                                'rating': rating,
                              });
                              await h.reload(['visits']);
                            });
                          }
                        },
                        child: Text(
                          v['rating'] == null
                              ? 'Rate visit'
                              : '★ ${v["rating"]}/5',
                        ),
                      ),
                  ],
                ),
            ]),
          ),
          gap(12),
        ],
      ],
  ], refresh: () => h.reload(Hub.sources[2]));
}

Widget recordsView(Hub h) {
  final x = h.cache['records'] ?? {};
  final rows = <Data>[
    for (final f in x['documents'] ?? [])
      {...f, 'label': f['title'], 'type': 'file'},
    for (final f in x['requests'] ?? [])
      {
        ...f,
        'label': f['kind'] == 'lab'
            ? 'Lab test · ${f["state"]}'
            : 'Medicine request',
        'type': 'order',
      },
    for (final f in x['visits'] ?? [])
      if (f['has_note'] == true)
        {
          ...f,
          'label': 'Consultation note',
          'type': 'visit',
          'created': f['starts'],
        },
  ]..sort((a, b) => b['created'].compareTo(a['created']));
  return feed([
    gap(6),
    tx('My records', 29),
    gap(),
    box(
      stack([
        tx('PATIENT ID', 11, lime),
        gap(9),
        SelectableText(
          h.me['patient_code'] ?? '',
          style: const TextStyle(
            fontSize: 22,
            color: white,
            fontWeight: FontWeight.bold,
          ),
        ),
        gap(6),
        tx(h.me['name'], 15, white),
        gap(),
        action(
          'Upload photo or PDF',
          () => h.run(() async {
            final bytes = await device.invokeMethod<Uint8List>('pick');
            if (bytes == null || !h.mounted) return;
            final title = await prompt(h.context, 'Name this record');
            if (title == null || !h.mounted) return;
            await h.api.call('records/upload', {
              'title': title,
              'data': base64Encode(bytes),
            });
            await h.reload(['records']);
          }),
          icon: Icons.file_upload_outlined,
        ),
      ]),
      color: ink,
    ),
    gap(12),
    sub(
      'Up to 4 MB each. Your assigned doctor can see these files during a confirmed visit. Exported copies stay on your device.',
    ),
    section('Documents'),
    if (rows.isEmpty)
      empty(
        Icons.folder_open,
        'No documents yet',
        'Uploads, prescriptions and reports will appear here.',
      ),
    for (final f in rows) ...[
      rowItem(
        Icons.picture_as_pdf_outlined,
        f['label'],
        join([fmt(f['created']), f['doctor'], 'Export PDF']),
        () => pdf(h, f['type'], f['id']),
      ),
      gap(10),
    ],
  ], refresh: () => h.reload(['records']));
}

Widget profileView(Hub h) => feed([
  gap(6),
  tx('My profile', 29),
  gap(),
  box(
    stack([
      Row(
        children: [
          CircleAvatar(
            radius: 32,
            backgroundColor: lime,
            child: tx(initial(h.name), 26),
          ),
          gap(),
          Expanded(
            child: stack([tx(h.me['name'], 20), sub(h.profile['email'] ?? '')]),
          ),
        ],
      ),
      gap(),
      SelectableText(h.me['patient_code'] ?? ''),
      gap(),
      tx(
        join([h.profile['city'], h.profile['phone'], h.profile['blood']]),
        14,
        pine,
      ),
      gap(),
      action(
        'Edit details',
        h.cache['profile'] == null ? null : () => h.show(EditProfile(h)),
        color: mint,
      ),
    ]),
  ),
  section('My care'),
  rowItem(
    Icons.shopping_bag_outlined,
    'Tests & medicines',
    'Prescriptions, bookings and deliveries',
    () => h.orders(),
  ),
  gap(10),
  rowItem(
    Icons.notifications_none,
    'Notifications',
    'Appointment and order updates',
    h.inbox,
  ),
  gap(10),
  rowItem(
    Icons.forum_outlined,
    'Message your doctor',
    'Only during confirmed visits',
    h.chat,
  ),
  gap(10),
  rowItem(
    Icons.help_outline,
    'Customer support',
    'Account, booking and payment issues',
    () => h.show(Support(h)),
  ),
  if (defaultTargetPlatform == TargetPlatform.android) ...[
    gap(10),
    rowItem(
      Icons.system_update,
      h.release == null ? 'Check for updates' : 'Update Swastha Care',
      h.release == null ? 'Android · 2.1.0' : h.release!['versionName'],
      () => h.release == null ? h.checkVersion(true) : h.install(),
    ),
  ],
  gap(10),
  rowItem(
    Icons.auto_awesome_outlined,
    'Care assistant',
    'Ask about a service',
    h.assistant,
  ),
  gap(10),
  rowItem(
    Icons.emergency_outlined,
    'Emergency',
    'Open the 112 dialler',
    () => open(h.context, 'tel:112'),
  ),
  gap(),
  Wrap(
    children: [
      for (final k in ['Privacy', 'Terms'])
        TextButton(
          onPressed: () => open(h.context, '$origin/#${k.toLowerCase()}'),
          child: Text(k),
        ),
    ],
  ),
  action(
    'Sign out',
    () async {
      if (await confirm(
        h.context,
        'Sign out?',
        'You can sign in again with your patient email.',
        'Sign out',
      )) {
        await h.api.signOut();
        if (h.mounted) h.widget.reset();
      }
    },
    color: white,
    text: red,
  ),
], refresh: () => h.reload(Hub.sources[4]));

class EditProfile extends StatefulWidget {
  final Hub h;
  const EditProfile(this.h, {super.key});
  @override
  State<EditProfile> createState() => _EditProfile();
}

class _EditProfile extends State<EditProfile> {
  static const fields = {
    'preferred': 'Preferred name',
    'phone': 'Phone number',
    'city': 'City',
    'birthday': 'Date of birth (YYYY-MM-DD)',
    'blood': 'Blood group (e.g. B+)',
    'emergency_name': 'Emergency contact',
    'emergency_phone': 'Emergency phone',
  };
  late final values = {
    for (final k in fields.keys) k: widget.h.profile[k]?.toString() ?? '',
  };
  @override
  Widget build(BuildContext c) => page(
    'Personal details',
    feed([
      for (final k in fields.keys) ...[
        TextFormField(
          initialValue: values[k],
          decoration: InputDecoration(labelText: fields[k]),
          onChanged: (v) => values[k] = v.trim(),
          keyboardType: k.endsWith('phone')
              ? TextInputType.phone
              : TextInputType.text,
        ),
        gap(),
      ],
      action('Save changes', () async {
        final h = widget.h;
        if (await h.run(() async {
              await h.api.call('profile', values);
              await h.reload(['profile']);
            }) &&
            c.mounted) {
          Navigator.pop(c);
        }
      }),
    ]),
  );
}

class Orders extends StatefulWidget {
  final Hub h;
  final String kind;
  const Orders(this.h, this.kind, {super.key});
  @override
  State<Orders> createState() => _Orders();
}

class _Orders extends State<Orders> {
  Hub get h => widget.h;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    await h.reload(['orders', 'directory']);
    if (mounted) setState(() {});
  }

  Future<void> send(Data q) async {
    final lab = q['kind'] == 'lab';
    final providers = h.providers.where((f) => f['kind'] == q['kind']);
    if (providers.isEmpty) {
      toast(context, 'No matching providers are available.');
      return;
    }
    final f = await showModalBottomSheet<Data>(
      context: context,
      builder: (c) => SafeArea(
        child: feed([
          tx(lab ? 'Choose lab' : 'Choose pharmacy', 22),
          gap(),
          for (final f in providers)
            ListTile(
              title: Text(f['name']),
              subtitle: Text(join([f['address'], f['city']])),
              onTap: () => Navigator.pop(c, f),
            ),
        ]),
      ),
    );
    if (f == null || !mounted) return;
    String? address;
    if (!lab && q['attachment'] != null) {
      final mode = await showDialog<String>(
        context: context,
        builder: (c) => SimpleDialog(
          title: const Text('Delivery method'),
          children: [
            for (final k in ['Pickup', 'Home delivery'])
              SimpleDialogOption(
                onPressed: () => Navigator.pop(c, k),
                child: Text(k),
              ),
          ],
        ),
      );
      if (mode == null || !mounted) return;
      if (mode == 'Home delivery') {
        address = await prompt(context, 'Delivery address', max: 360);
        if (address == null) return;
      }
    }
    if (!mounted ||
        !await confirm(
          context,
          'Send request?',
          join([f['name'], q['details'], address]),
          'Send',
        ) ||
        !mounted) {
      return;
    }
    await h.run(() async {
      await h.api.call('order', {
        'id': q['id'],
        'action': 'send',
        'provider': f['id'],
        'delivery': ?address,
      });
      await load();
    });
  }

  @override
  Widget build(BuildContext c) {
    final rows = h
        .list('orders')
        .where((x) => widget.kind == '' || x['kind'] == widget.kind);
    return page(
      widget.kind == 'lab'
          ? 'Lab tests'
          : widget.kind == 'pharmacy'
          ? 'Medicines'
          : 'Tests & medicines',
      feed([
        h.status(['orders', 'directory']),
        if (rows.isEmpty)
          empty(
            Icons.receipt_long_outlined,
            'No requests yet',
            'Your doctor’s test and medicine requests will appear here.',
          ),
        for (final q in rows) ...[
          box(
            stack([
              chip(
                '${q['kind'] == 'lab' ? 'Lab' : 'Pharmacy'} · ${q['state']}',
              ),
              gap(10),
              tx(q['details'], 18),
              gap(6),
              sub(
                join([
                  q['doctor'],
                  q['destination'],
                  if (q['scheduled'] != null) fmt(q['scheduled']),
                  q['delivery'],
                  q['result'],
                  if (q['paid_at'] != null) 'Paid ₹${q['amount']}',
                ]),
              ),
              gap(),
              if (['issued', 'declined'].contains(q['state']))
                action(
                  q['kind'] == 'lab' ? 'Choose lab' : 'Choose pharmacy',
                  () => send(q),
                ),
              Wrap(
                children: [
                  TextButton(
                    onPressed: () => pdf(h, 'order', q['id']),
                    child: const Text('Request PDF'),
                  ),
                  if (q['attachment'] != null)
                    TextButton(
                      onPressed: () => pdf(h, 'file', q['attachment']),
                      child: const Text('Attached PDF'),
                    ),
                ],
              ),
            ]),
          ),
          gap(),
        ],
      ], refresh: load),
    );
  }
}

class Notifications extends StatefulWidget {
  final Hub h;
  const Notifications(this.h, {super.key});
  @override
  State<Notifications> createState() => _Notifications();
}

class _Notifications extends State<Notifications> {
  Hub get h => widget.h;
  bool archived = false;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    await h.reload(['inbox', 'orders']);
    if (mounted) setState(() {});
  }

  Future<void> update(String action, [String? id]) => h.run(() async {
    await h.api.call('inbox', {'action': action, 'id': id});
    await load();
  });
  @override
  Widget build(BuildContext c) {
    final alerts = (h.cache['inbox']?['alerts'] as List? ?? []).where(
      (a) => a['archived'] == archived,
    );
    return page(
      'Notifications',
      feed([
        h.status(['inbox']),
        if (h.unavailable.contains('inbox')) ...[
          sub('Recent activity from your visits and orders'),
          gap(),
          for (final v in [...h.next, ...h.requests]) ...[
            rowItem(
              Icons.event,
              v['doctor'],
              v['day'] == null ? fmt(v['starts']) : 'Requested · ${v["day"]}',
              () {
                Navigator.pop(c);
                h.go(2);
              },
            ),
            gap(),
          ],
          for (final x in h.list('orders')) ...[
            rowItem(
              Icons.description_outlined,
              x['doctor'],
              '${x['kind']} · ${x['state']}',
              () => h.orders(x['kind']),
            ),
            gap(),
          ],
          if (h.next.isEmpty && h.requests.isEmpty && h.list('orders').isEmpty)
            sub('No recent activity.'),
        ] else ...[
          Wrap(
            children: [
              TextButton(
                onPressed: () => setState(() => archived = !archived),
                child: Text(archived ? 'Inbox' : 'Archive'),
              ),
              TextButton(
                onPressed: () => update('readAll'),
                child: const Text('Mark all read'),
              ),
            ],
          ),
          if (alerts.isEmpty) sub('No notifications here.'),
          for (final a in alerts) ...[
            box(
              stack([
                tx(a['title'], 16),
                sub(fmt(a['created'])),
                Wrap(
                  children: [
                    TextButton(
                      onPressed: () =>
                          update(a['seen'] ? 'unread' : 'read', a['id']),
                      child: Text(a['seen'] ? 'Mark unread' : 'Mark read'),
                    ),
                    TextButton(
                      onPressed: () =>
                          update(archived ? 'restore' : 'archive', a['id']),
                      child: Text(archived ? 'Restore' : 'Archive'),
                    ),
                  ],
                ),
              ]),
              color: a['seen'] ? white : mint,
              tap: () async {
                await update('read', a['id']);
                if (!c.mounted) return;
                Navigator.pop(c);
                final p = a['page'];
                if (p.startsWith('support/')) {
                  h.show(Support(h, id: p.split('/').last));
                } else if (p.startsWith('messages/')) {
                  await h.reload(['threads']);
                  if (!h.mounted) return;
                  final t = h
                      .list('threads')
                      .where((x) => x['id'] == p.split('/').last);
                  if (t.isEmpty) {
                    h.chat();
                  } else {
                    h.show(Thread(h, t.first['id'], t.first['partner']));
                  }
                } else if (p == 'messages') {
                  h.chat();
                } else if (p.startsWith('orders')) {
                  h.orders();
                } else {
                  h.go(p == 'records' ? 3 : 2);
                }
              },
            ),
            gap(10),
          ],
        ],
      ], refresh: load),
    );
  }
}

class Conversations extends StatefulWidget {
  final Hub h;
  const Conversations(this.h, {super.key});
  @override
  State<Conversations> createState() => _Conversations();
}

class _Conversations extends State<Conversations> {
  Hub get h => widget.h;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    await h.reload(['threads']);
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext c) => page(
    'Message your doctor',
    feed([
      sub(
        'Only you and the assigned doctor can read this chat. Access ends with the visit.',
      ),
      gap(),
      h.status(['threads']),
      if (h.unavailable.contains('threads'))
        sub('Messaging is not available on this server yet.')
      else if (h.list('threads').isEmpty)
        empty(
          Icons.chat_bubble_outline,
          'No active conversations',
          'Conversations open with a confirmed appointment.',
        ),
      for (final t in h.list('threads')) ...[
        rowItem(
          Icons.person_outline,
          t['partner'],
          join([t['facility'], fmt(t['starts']), '${t["unread"]} unread']),
          () async {
            await push(c, Thread(h, t['id'], t['partner']));
            if (mounted) load();
          },
        ),
        gap(),
      ],
    ], refresh: load),
  );
}

class Thread extends StatefulWidget {
  final Hub h;
  final String id, partner;
  const Thread(this.h, this.id, this.partner, {super.key});
  @override
  State<Thread> createState() => _Thread();
}

class _Thread extends State<Thread> with WidgetsBindingObserver {
  Timer? poll, expiry;
  List messages = [];
  bool busy = false, closed = false;
  final text = TextEditingController();
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    load();
    poll = Timer.periodic(const Duration(seconds: 12), (_) {
      if (WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed &&
          !closed &&
          !busy) {
        load();
      }
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    text.dispose();
    poll?.cancel();
    expiry?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      load();
    } else if (mounted) {
      setState(() => messages = []);
    }
  }

  void close() {
    if (mounted) {
      setState(() {
        messages = [];
        closed = true;
      });
    }
  }

  Future<void> load([bool send = false]) async {
    if (busy || closed || send && text.text.trim().isEmpty) return;
    setState(() => busy = true);
    try {
      final d = await widget.h.api.call('thread', {
        'id': widget.id,
        if (send) 'body': text.text.trim(),
      });
      if (!mounted || closed) return;
      if (send) text.clear();
      expiry?.cancel();
      expiry = Timer(
        DateTime.parse(d['expires']).difference(DateTime.now()),
        close,
      );
      messages = d['messages'];
    } catch (e) {
      close();
      if (mounted) toast(context, message(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext c) => page(
    widget.partner,
    closed
        ? Center(child: tx('Conversation unavailable'))
        : Column(
            children: [
              sub('For emergencies, call 112.'),
              Expanded(
                child: ListView.builder(
                  reverse: true,
                  padding: const EdgeInsets.all(18),
                  itemCount: messages.length,
                  itemBuilder: (_, i) {
                    final x = messages[messages.length - i - 1];
                    return Align(
                      alignment: x['mine']
                          ? Alignment.centerRight
                          : Alignment.centerLeft,
                      child: Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: box(
                          stack([
                            tx(x['body']),
                            gap(5),
                            tx(
                              join([
                                fmt(x['created']),
                                if (x['mine'])
                                  x['opened'] == null ? 'Sent' : 'Read',
                              ]),
                              11,
                              soft,
                            ),
                          ]),
                          color: x['mine'] ? lime : white,
                        ),
                      ),
                    );
                  },
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: text,
                        readOnly: busy,
                        maxLength: 1200,
                        decoration: const InputDecoration(
                          hintText: 'Write a message',
                          counterText: '',
                        ),
                      ),
                    ),
                    gap(8),
                    circle(
                      Icons.send_rounded,
                      'Send',
                      () => load(true),
                      bg: lime,
                    ),
                  ],
                ),
              ),
            ],
          ),
  );
}

class Guide extends StatefulWidget {
  final Hub h;
  const Guide(this.h, {super.key});
  @override
  State<Guide> createState() => _Guide();
}

class _Guide extends State<Guide> {
  final ctrl = TextEditingController();
  List links = [];
  @override
  void dispose() {
    ctrl.dispose();
    super.dispose();
  }

  Future<void> ask() async {
    if (ctrl.text.trim().isEmpty) return;
    await widget.h.run(() async {
      final rows = await widget.h.api.call('guide', {
        'query': ctrl.text.trim(),
      });
      if (mounted) {
        setState(() => links = rows);
        if (links.isEmpty) {
          toast(context, 'Try bookings, reports or medicines.');
        }
      }
    });
  }

  void visit(String dest) {
    final h = widget.h;
    Navigator.pop(context);
    switch (dest.split('/').first) {
      case 'support':
        h.show(Support(h));
      case 'inbox':
        h.inbox();
      case 'messages':
        h.chat();
      case 'orders':
        h.orders();
      case 'records':
        h.go(3);
      case 'visits':
        h.go(2);
      case 'profile':
        h.go(4);
      case 'emergency':
        open(h.context, 'tel:112');
      default:
        h.find();
    }
  }

  @override
  Widget build(BuildContext c) => page(
    'Care assistant',
    feed([
      box(
        stack([
          tx('What can I help you find?', 21),
          gap(10),
          sub(
            'Ask about appointments, reports or medicines. Do not enter medical details. This guide only finds services.',
          ),
        ]),
        color: mint,
      ),
      gap(),
      TextField(
        controller: ctrl,
        maxLength: 120,
        onSubmitted: (_) => ask(),
        decoration: InputDecoration(
          hintText: 'Where are my reports?',
          suffixIcon: IconButton(
            onPressed: ask,
            icon: const Icon(Icons.arrow_forward),
          ),
        ),
      ),
      TextButton(
        onPressed: () => visit('support'),
        child: const Text('Contact customer support'),
      ),
      for (final l in links) ...[
        rowItem(
          Icons.arrow_outward,
          l['label'],
          l['answer'] ?? 'Open service',
          () => visit(l['page']),
        ),
        gap(),
      ],
    ]),
  );
}
