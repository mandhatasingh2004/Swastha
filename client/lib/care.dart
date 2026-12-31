part of 'main.dart';

class Directory extends StatefulWidget {
  final Hub h;
  final String kind;
  final int? specialty;
  final bool embedded;
  const Directory(
    this.h,
    this.kind,
    this.specialty, {
    this.embedded = false,
    super.key,
  });
  @override
  State<Directory> createState() => _Dir();
}

class _Dir extends State<Directory> {
  Hub get h => widget.h;
  late String kind = widget.kind;
  late int? spec = widget.specialty;
  String search = '';
  bool saved = false, locating = false;
  List? here;
  @override
  void initState() {
    super.initState();
    if (!widget.embedded) load();
  }

  Future<void> load() async {
    await h.reload(['directory', 'saved']);
    if (mounted) setState(() {});
  }

  double distance(dynamic f) {
    if (here == null || f['lat'] == null || f['lng'] == null) {
      return double.infinity;
    }
    const rad = math.pi / 180;
    final a = (here![0] as num) * rad,
        b = double.parse('${f['lat']}') * rad,
        lon = (double.parse('${f['lng']}') - here![1]) * rad;
    return 6371 *
        math.acos(
          (math.sin(a) * math.sin(b) +
                  math.cos(a) * math.cos(b) * math.cos(lon))
              .clamp(-1, 1),
        );
  }

  Future<void> locate() async {
    if (here != null) {
      setState(() => here = null);
      return;
    }
    if (locating) return;
    setState(() => locating = true);
    try {
      here = await device.invokeListMethod('locate');
    } catch (e) {
      if (mounted) toast(context, message(e));
    } finally {
      if (mounted) setState(() => locating = false);
    }
  }

  @override
  Widget build(BuildContext c) {
    final entries = h.providers.where((f) {
      if (!categories.containsKey(f['kind']) ||
          kind != '' && f['kind'] != kind) {
        return false;
      }
      if (saved && !h.list('saved').any((s) => s['id'] == f['id'])) {
        return false;
      }
      final data = join([
        f['name'],
        f['address'],
        f['city'],
        f['specialty'],
        f['departments'],
        for (final d in f['doctors'])
          join([d['name'], d['department'], d['specialty']]),
      ]).toLowerCase();
      return data.contains(search.toLowerCase().trim()) &&
          (spec == null || RegExp(terms[spec!]).hasMatch(data));
    }).toList();
    if (here != null) {
      entries.sort((a, b) => distance(a).compareTo(distance(b)));
    }
    final body = Column(
      children: [
        if (!widget.embedded) h.status(['directory']),
        Padding(
          padding: const EdgeInsets.fromLTRB(18, 8, 18, 0),
          child: stack([
            if (widget.embedded) ...[tx('Explore care', 28), gap()],
            Row(
              children: [
                Expanded(
                  child: TextField(
                    decoration: const InputDecoration(
                      prefixIcon: Icon(Icons.search),
                      hintText: 'Name, specialty or city',
                    ),
                    onChanged: (s) => setState(() => search = s),
                  ),
                ),
                gap(9),
                circle(
                  Icons.near_me_outlined,
                  'Nearest first',
                  locate,
                  bg: here == null ? white : lime,
                ),
              ],
            ),
            gap(10),
            if (locating) sub('Finding your approximate location…'),
            if (here != null) sub('Nearest first · Tap the arrow to clear'),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (final k in ['', ...categories.keys])
                    Padding(
                      padding: const EdgeInsets.only(right: 8),
                      child: ChoiceChip(
                        showCheckmark: false,
                        selectedColor: lime,
                        label: Text(categories[k] ?? 'All'),
                        selected: kind == k,
                        onSelected: (_) => setState(() => kind = k),
                      ),
                    ),
                  if (!h.unavailable.contains('saved'))
                    FilterChip(
                      label: const Text('Saved'),
                      selected: saved,
                      onSelected: (v) => setState(() => saved = v),
                    ),
                ],
              ),
            ),
            if (spec != null)
              InputChip(
                label: Text(specialties[spec!]),
                onDeleted: () => setState(() => spec = null),
              ),
          ]),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: load,
            child: ListView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(18),
              itemCount: math.max(1, entries.length),
              itemBuilder: (_, i) {
                if (entries.isEmpty) {
                  return h.pending.contains('directory')
                      ? gap()
                      : empty(
                          Icons.travel_explore,
                          'No matching providers',
                          'Try a different area or broaden your search.',
                        );
                }
                final f = entries[i], km = distance(f);
                return Padding(
                  padding: const EdgeInsets.only(bottom: 14),
                  child: box(
                    Row(
                      children: [
                        portrait(h, f, 85),
                        gap(13),
                        Expanded(
                          child: stack([
                            tx(f['name'], 18, ink, FontWeight.w800, 2),
                            gap(5),
                            sub(
                              join([
                                f['city'],
                                if (km.isFinite) '${km.toStringAsFixed(1)} km',
                              ]),
                            ),
                            gap(6),
                            tx(
                              join([
                                f['specialty'] ?? categories[f['kind']],
                                if (f['beds'] != null)
                                  '${f["beds"]} beds available',
                              ]),
                              12,
                              pine,
                            ),
                          ]),
                        ),
                        const Icon(Icons.chevron_right_rounded),
                      ],
                    ),
                    pad: 12,
                    tap: () async {
                      await push(c, ProviderView(h, f));
                      if (mounted) setState(() {});
                    },
                  ),
                );
              },
            ),
          ),
        ),
      ],
    );
    return widget.embedded ? body : page(categories[kind] ?? 'Find care', body);
  }
}

Widget portrait(Hub h, Data f, double size) {
  final id = f['photo'] ?? (f['pictured'] == true ? f['id'] : null);
  final placeholder = Container(
    color: mint,
    alignment: Alignment.center,
    child: Icon(
      switch (f['kind']) {
        'hospital' => Icons.local_hospital_outlined,
        'clinic' => Icons.medical_services_outlined,
        _ => Icons.person_outline_rounded,
      },
      size: size * .44,
      color: pine,
    ),
  );
  return ClipRRect(
    borderRadius: BorderRadius.circular(18),
    child: SizedBox.square(
      dimension: size,
      child: id == null
          ? placeholder
          : FutureBuilder(
              future: h.api.photo(id),
              builder: (_, s) => s.hasData
                  ? Image.memory(
                      s.data!,
                      fit: BoxFit.cover,
                      cacheWidth: 480,
                      errorBuilder: (_, _, _) => placeholder,
                    )
                  : placeholder,
            ),
    ),
  );
}

class ProviderView extends StatefulWidget {
  final Hub h;
  final Data f;
  const ProviderView(this.h, this.f, {super.key});
  @override
  State<ProviderView> createState() => _Provider();
}

class _Provider extends State<ProviderView> {
  Hub get h => widget.h;
  Data get f => widget.f;
  String? dept;
  String group(dynamic d) => d['department'] ?? d['specialty'] ?? 'General';
  Future<void> book(Data d) async {
    final now = DateTime.now().toUtc().add(const Duration(minutes: 330));
    final day = await showDatePicker(
      context: context,
      initialDate: now,
      firstDate: now,
      lastDate: now.add(const Duration(days: 90)),
      helpText: 'Choose your preferred date',
    );
    if (day == null || !mounted) return;
    final value = day.toIso8601String().split('T').first;
    if (!await confirm(
      context,
      'Request a visit?',
      '${d["name"]} at ${f["name"]}\n${fmt(value, time: false)} · ₹${d["fee"]}\n\nThe provider will confirm your time.',
      'Request visit',
    )) {
      return;
    }
    if (!mounted) return;
    final ok = await h.run(() async {
      await h.api.call('book', {
        'day': value,
        'facility': f['id'],
        'doctor': d['id'],
      });
    });
    if (ok && mounted) {
      Navigator.of(context).popUntil((r) => r.isFirst);
      h.go(2);
      toast(h.context, 'Request sent. Check Visits for confirmation.');
    }
  }

  @override
  Widget build(BuildContext c) {
    final doctors = f['doctors'] as List;
    final groups = {
      for (final d in doctors) group(d),
      ...('${f['departments'] ?? ''}')
          .split(RegExp('[,;\n]'))
          .map((s) => s.trim())
          .where((s) => s.isNotEmpty),
    };
    final destination = f['lat'] != null && f['lng'] != null
        ? '${f["lat"]},${f["lng"]}'
        : join([f['address'], f['city']]);
    final saved = h.list('saved').any((s) => s['id'] == f['id']);
    return page(
      'Provider',
      feed([
        box(
          stack([
            Row(
              children: [
                portrait(h, f, 86),
                gap(),
                Expanded(
                  child: stack([
                    tx(f['name'], 21),
                    gap(6),
                    sub(join([f['address'], f['city']])),
                  ]),
                ),
              ],
            ),
            gap(),
            if (f['about'] != null) ...[sub(f['about']), gap()],
            tx(join([f['hours'], f['contact']]), 14, pine),
            if (f['beds'] != null) ...[
              gap(10),
              chip('${f["beds"]} beds available'),
              gap(6),
              sub('Updated ${fmt(f["updated"])}. Call ahead to confirm.'),
            ],
            gap(),
            action(
              'Directions',
              () => open(
                c,
                Uri.https('www.google.com', '/maps/dir/', {
                  'api': '1',
                  'destination': destination,
                }).toString(),
              ),
              icon: Icons.near_me_outlined,
            ),
          ]),
        ),
        if (groups.isNotEmpty) ...[
          section('Departments'),
          Wrap(
            spacing: 7,
            children: [
              for (final g in groups)
                ChoiceChip(
                  selectedColor: lime,
                  label: Text(g),
                  selected: dept == g,
                  onSelected: (b) => setState(() => dept = b ? g : null),
                ),
            ],
          ),
        ],
        section('Consultations'),
        if (doctors.where((d) => dept == null || group(d) == dept).isEmpty)
          sub('No doctors listed in this department.'),
        for (final d in doctors)
          if (dept == null || group(d) == dept) ...[
            box(
              stack([
                Row(
                  children: [
                    portrait(h, d, 54),
                    gap(12),
                    Expanded(
                      child: stack([
                        tx(d['name'], 17),
                        sub(d['specialty'] ?? group(d)),
                      ]),
                    ),
                    if (d['fee'] != null) tx('₹${d["fee"]}', 18, pine),
                  ],
                ),
                gap(),
                if (d['fee'] == null)
                  sub('Booking opens when the fee is set.')
                else
                  action(
                    'Request a date',
                    () => book(d),
                    icon: Icons.calendar_today_outlined,
                  ),
              ]),
            ),
            gap(12),
          ],
      ]),
      actions: [
        if (!h.unavailable.contains('saved'))
          IconButton(
            tooltip: 'Save provider',
            icon: Icon(saved ? Icons.bookmark : Icons.bookmark_border),
            onPressed: () async {
              await h.run(() async {
                await h.api.call('saved', {'id': f['id'], 'save': !saved});
                await h.reload(['saved']);
              });
              if (mounted) setState(() {});
            },
          ),
      ],
    );
  }
}
