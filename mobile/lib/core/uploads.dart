import 'package:dio/dio.dart';
import 'package:image_picker/image_picker.dart';

/// Yüklenecek dosyanın çok parçalı form alanı.
///
/// Sunucu türü Content-Type'a göre süzer (server/src/middleware/upload.js) ve
/// WAV için yalnızca `audio/wav` kabul eder; mime paketi `audio/x-wav` verir.
Future<MultipartFile> uploadPart(String path, String name) async {
  final isWav = name.toLowerCase().endsWith('.wav');
  return MultipartFile.fromBytes(
    await XFile(path).readAsBytes(),
    filename: name,
    contentType: isWav ? DioMediaType('audio', 'wav') : null,
  );
}
