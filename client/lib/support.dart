part of 'main.dart';

class Support extends StatefulWidget {
  final Hub h;
  final String? id;
  const Support(this.h, {this.id, super.key});
  @override
  State<Support> createState() => _Support();
}

class _Support extends State<Support> {
  final subject = TextEditingController(), body = TextEditingController();
  Hub get h => widget.h;
  String? id;
  bool creating = false, loading = true, busy = false;
  String? error;
  List tickets = [];
  Data? ticket;
  @override
  void initState() {
    super.initState();
    id = widget.id;
    load();
  }

  @override
  void dispose() {
    subject.dispose();
    body.dispose();
    super.dispose();
  }

  Future<void> load() async {
    if (!mounted) return;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      if (id == null) {
        tickets = await h.api.call('support');
      } else {
        ticket = await h.api.call('support/$id');
      }
    } catch (e) {
      error = message(e);
    }
    if (mounted) setState(() => loading = false);
  }

  Future<void> send(String op) async {
    if (busy) return;
    setState(() => busy = true);
    try {
      final res = await h.api.call('support', {
        'action': op,
        'id': id,
        'subject': subject.text,
        'body': body.text,
      });
      if (!mounted) return;
      id = res['id'];
      creating = false;
      body.clear();
      subject.clear();
      await load();
    } catch (e) {
      if (mounted) toast(context, message(e));
    }
    if (mounted) setState(() => busy = false);
  }

  @override
  Widget build(BuildContext c) => page(
    'Customer support',
    feed([
      sub(
        'Swastha support can help with your account, bookings and payments. For medical questions, contact your doctor. Never send medical records, passwords or OTPs.',
      ),
      gap(),
      if (loading)
        const LinearProgressIndicator()
      else if (error != null) ...[
        sub(error!),
        action('Retry', load),
      ] else if (id == null && !creating) ...[
        action('New ticket', () => setState(() => creating = true)),
        gap(),
        if (tickets.isEmpty)
          sub('Your support conversations will appear here.'),
        for (final t in tickets) ...[
          rowItem(
            Icons.forum_outlined,
            t['subject'],
            join([t['state'], fmt(t['updated'])]),
            () {
              id = t['id'];
              load();
            },
          ),
          gap(10),
        ],
      ] else ...[
        TextButton(
          onPressed: busy
              ? null
              : () {
                  id = null;
                  ticket = null;
                  creating = false;
                  subject.clear();
                  body.clear();
                  load();
                },
          child: const Text('← All tickets'),
        ),
        if (creating)
          TextField(
            controller: subject,
            maxLength: 90,
            decoration: const InputDecoration(labelText: 'Subject'),
          )
        else ...[
          tx(ticket!['subject'], 22),
          sub(ticket!['state']),
          gap(),
          for (final m in ticket!['messages']) ...[
            box(
              stack([
                sub(
                  join([
                    m['mine'] ? 'You' : 'Swastha support',
                    fmt(m['created']),
                  ]),
                ),
                gap(6),
                tx(m['body'], 15),
              ]),
              color: m['mine'] ? mint : white,
            ),
            gap(10),
          ],
        ],
        if (ticket?['state'] == 'Closed')
          action('Reopen ticket', busy ? null : () => send('reopen'))
        else ...[
          TextField(
            controller: body,
            maxLength: 1200,
            minLines: 2,
            maxLines: 5,
            decoration: const InputDecoration(labelText: 'Message to support'),
          ),
          action(
            'Send to support',
            busy ? null : () => send(creating ? 'create' : 'reply'),
          ),
          if (!creating)
            TextButton(
              onPressed: busy ? null : () => send('close'),
              child: const Text('Mark resolved'),
            ),
        ],
      ],
    ], refresh: load),
  );
}
