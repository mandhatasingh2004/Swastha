import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:flutter/foundation.dart';

typedef Data = Map<String, dynamic>;
const origin = String.fromEnvironment(
  'API_URL',
  defaultValue: 'https://swastha.up.railway.app',
);

class MissingEndpoint implements Exception {
  @override
  String toString() => 'This service is not available on this server yet.';
}

class Api {
  String? _token;
  VoidCallback? expired;
  final _images = <String, Future<Uint8List>>{};
  void clear() {
    _token = null;
    _images.clear();
  }

  Future<http.Response> request(String path, [Data? body]) async {
    final session = _token;
    final headers = {
      'Content-Type': 'application/json',
      'x-native': '1',
      if (session != null) 'Authorization': 'Bearer $session',
    };
    final uri = Uri.parse('$origin/api/$path');
    late http.Response res;
    try {
      res =
          await (body == null
                  ? http.get(uri, headers: headers)
                  : http.post(uri, headers: headers, body: jsonEncode(body)))
              .timeout(const Duration(seconds: 24));
    } catch (_) {
      throw 'Connection interrupted. Refresh before trying again.';
    }
    if (session != _token) throw 'Session changed.';
    if (res.statusCode == 404 ||
        (res.statusCode == 200 &&
            res.headers['content-type']?.contains('text/html') == true)) {
      throw MissingEndpoint();
    }
    if (res.statusCode >= 400) {
      if (res.statusCode == 401 && session != null) {
        clear();
        expired?.call();
      }
      if (res.statusCode == 429) {
        throw 'Too many requests. Try again in a minute.';
      }
      String? reason;
      try {
        reason = jsonDecode(utf8.decode(res.bodyBytes))['message'] as String;
      } catch (_) {}
      throw reason ?? 'Could not complete the request.';
    }
    return res;
  }

  Future<dynamic> call(String path, [Data? body]) async {
    if (path == 'register' && body?['kind'] != 'patient') {
      throw 'Only patient registration is available.';
    }
    final res = await request(path, body);
    final value = jsonDecode(utf8.decode(res.bodyBytes));
    if (path == 'login') {
      if (value['token'] is! String) throw 'Mobile sign-in is unavailable.';
      _token = value['token'];
    }
    return value;
  }

  Future<Data> signIn(String email, String password) async {
    await call('login', {'email': email, 'password': password});
    try {
      final profile = await call('me');
      if (profile['kind'] != 'patient' || profile['verified'] != true) {
        throw 'Use the desktop website for a staff or provider account.';
      }
      return profile;
    } catch (_) {
      await signOut();
      rethrow;
    }
  }

  Future<void> signOut() async {
    try {
      if (_token != null) await call('logout', {});
    } catch (_) {
    } finally {
      clear();
    }
  }

  Future<Uint8List> photo(String id) => _images.putIfAbsent(
    id,
    () async => (await request('photos/$id')).bodyBytes,
  );
}
