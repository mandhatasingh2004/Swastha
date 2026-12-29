import 'package:flutter_test/flutter_test.dart';
import 'package:swastha/main.dart';
import 'package:swastha/api.dart';

class EmptyApi extends Api {
  @override
  Future<dynamic> call(String path, [Data? body]) async =>
      path == 'me' ? null : {'facilities': [], 'slots': []};
}

void main() {
  testWidgets(
    'Public directory and registration are reachable without staff controls',
    (tester) async {
      await tester.pumpWidget(Swastha(service: EmptyApi()));
      await tester.pumpAndSettle();
      expect(find.text('Practice'), findsNothing);
      await tester.tap(find.text('Find a doctor'));
      await tester.pumpAndSettle();
      expect(find.text('No matching practices'), findsOneWidget);
      await tester.tap(find.text('Sign in'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('New here? Create account'));
      await tester.pumpAndSettle();
      expect(find.text('Create account'), findsOneWidget);
    },
  );
}
