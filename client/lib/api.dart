import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:flutter/foundation.dart';

typedef Data = Map<String, dynamic>;

class Api {
  String? token;
  Future<dynamic> call(String path, [Data? body]) async {
    const configured = String.fromEnvironment('API_URL');
    final base = configured.isEmpty
        ? (kIsWeb ? Uri.base.origin : "https://swastha.up.railway.app")
        : configured;
    if (base.isEmpty) throw 'Configure API_URL for the mobile app.';
    final uri = Uri.parse('$base/api/$path');
    final headers = {
      'Content-Type': 'application/json',
      if (!kIsWeb) 'x-native': '1',
      if (token != null) 'Authorization': 'Bearer $token',
    };
    final response =
        await (body == null
                ? http.get(uri, headers: headers)
                : http.post(uri, headers: headers, body: jsonEncode(body)))
            .timeout(const Duration(seconds: 18));
    if (response.statusCode == 401 && path == 'me') return null;
    final data = jsonDecode(utf8.decode(response.bodyBytes));
    if (response.statusCode >= 400) {
      throw data['message'] ?? 'Could not complete request.';
    }
    if (path == 'login') token = data['token'];
    if (path == 'logout') token = null;
    return data;
  }
}
