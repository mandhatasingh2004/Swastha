import 'package:flutter_test/flutter_test.dart';
import 'package:swastha/main.dart';
import 'package:swastha/api.dart';
import 'package:material_ui/material_ui.dart';

class Fixture extends Api {
  String role = 'patient';
  bool revoked = false;
  @override
  Future<void> signOut() async {
    revoked = true;
  }

  @override
  Future<dynamic> call(String path, [Data? body]) async => switch (path) {
    'me' => {
      'kind': role,
      'verified': true,
      'name': 'Patient',
      'patient_code': 'SW-TEST',
    },
    'profile' => {'city': 'Pune'},
    'directory' => {'facilities': []},
    'inbox' => {'alerts': []},
    'records' => {'documents': [], 'visits': [], 'requests': []},
    _ => [],
  };
}

void main() {
  test(
    'A provider session from a legacy server is immediately revoked',
    () async {
      final api = Fixture()..role = 'doctor';
      await expectLater(
        api.signIn('a@example.invalid', 'password'),
        throwsA(isA<String>()),
      );
      expect(api.revoked, isTrue);
    },
  );
  testWidgets('Registration is exclusively for patients', (t) async {
    await t.pumpWidget(Swastha(service: Fixture()));
    await t.ensureVisible(find.text('New here? Create patient account'));
    await t.tap(find.text('New here? Create patient account'));
    await t.pumpAndSettle();
    expect(find.text('Create patient account'), findsOneWidget);
    expect(find.byType(DropdownButtonFormField<String>), findsNothing);
    expect(find.text('Hospital'), findsNothing);
  });
  testWidgets('Patient visits and records remain in the app', (t) async {
    await t.pumpWidget(Swastha(service: Fixture()));
    await t.enterText(find.byType(TextField).first, 'patient@example.invalid');
    await t.enterText(find.byType(TextField).last, 'sample-only');
    await t.ensureVisible(find.text('Sign in'));
    await t.tap(find.text('Sign in'));
    await t.pumpAndSettle();
    for (final name in ['Hospitals', 'Clinics', 'Doctors']) {
      expect(find.text(name), findsOneWidget);
    }
    for (final name in ['Practice', 'Review', 'Finance']) {
      expect(find.text(name), findsNothing);
    }
    await t.tap(find.text('Visits'));
    await t.pumpAndSettle();
    expect(find.text('My visits'), findsOneWidget);
    await t.tap(find.text('Records'));
    await t.pumpAndSettle();
    expect(find.text('Upload photo or PDF'), findsOneWidget);
  });
}
