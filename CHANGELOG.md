# ChatFlow - Sürüm Notları

## v1.0.0 - 27 Ocak 2026

### 🎉 İlk Büyük Sürüm

ChatFlow'un ilk kapsamlı sürümü yayınlandı! Bu sürüm, güçlü güvenlik özellikleri, kapsamlı özelleştirme seçenekleri ve zengin iletişim araçları içermektedir.

---

## ✨ Yeni Özellikler

### 👤 Hesap ve Oturum Yönetimi
- **Hesap Dondurma/Silme**: Hesabınızı geçici olarak dondurabilir veya kalıcı olarak silebilirsiniz
- **Oturum Listesi**: Tüm aktif oturumlarınızı görüntüleyin ve yönetin
- **Uzaktan Çıkış**: Herhangi bir cihazdan uzaktan oturumu sonlandırın
- **Çoklu Cihaz Yönetimi**: Birden fazla cihazda eşzamanlı kullanım
- **Cihaz İsimlendirme**: Cihazlarınıza özel isimler verin
- **Güvenli Cihazlar**: Güvendiğiniz cihazları işaretleyin
- **Oturum Zaman Aşımı**: Özelleştirilebilir oturum süreleri
- **Giriş Geçmişi**: Hesap etkinlik günlüğü ile tüm girişleri takip edin
- **Profil Rozetleri**: Doğrulama ve özel rozetler

### 🎨 Tema ve Görünüm Özelleştirme
- **Tema Planlama**: Gün ve saat bazlı otomatik tema değişimi
- **Sistem Teması Desteği**: İşletim sistemi temasıyla senkronizasyon
- **Yazı Boyutu/Satır Aralığı**: Tamamen özelleştirilebilir metin görünümü
- **Font Ailesi Seçimi**: Çeşitli yazı tipleri arasından seçim
- **Mesaj Baloncuk Stilleri**: Yuvarlak veya düz köşeli baloncuklar
- **Animasyon Yoğunluğu**: Animasyon seviyesini ayarlayın
- **Kompakt/Geniş Mod**: Arayüz yoğunluğunu tercihlerinize göre ayarlayın
- **Özel Arka Planlar**: Her sohbet için ayrı duvar kağıdı desteği
- **Arka Plan Blur/Opacity**: Sohbet arka planı özelleştirme
- **Zaman/Tarih Formatı**: 12/24 saat ve yerel tarih formatları
- **Scrollbar Stili**: Özelleştirilebilir kaydırma çubukları
- **İkon Seti Seçimi**: Farklı ikon stilleri
- **Kod Blokları Teması**: Syntax highlighting ile kod paylaşımı
- **Renk Körlüğü Modları**: Erişilebilirlik desteği
- **Tema Paylaşma**: JSON export/import ile tema paylaşımı

### 🔔 Bildirim Sistemi
- **Global Sessize Alma**: Tüm bildirimleri tek tuşla kapatın
- **Sunucu/Grup Bazlı Ayarlar**: Her sohbet için ayrı bildirim tercihleri
- **Bildirim Türü Ayrımı**: Mention, DM, grup ve sistem bildirimleri ayrı yönetim
- **Ses ve Pop-up**: Özelleştirilebilir bildirim türleri
- **Rahatsız Etmeyin Saatleri**: DND modunda otomatik sessizlik
- **Farklı Bildirim Sesleri**: Çeşitli bildirim sesleri arasından seçim

### 🔐 Güvenlik Özellikleri
- **İki Faktörlü Doğrulama (2FA)**: Google Authenticator desteği
- **Yedek Kodlar**: 2FA için kurtarma kodları
- **Passkey (WebAuthn)**: Şifresiz güvenli giriş
- **E-posta Doğrulama**: Hesap güvenliği için e-posta onayı
- **Şifre Sıfırlama**: Güvenli şifre kurtarma akışı
- **Şifre Güç Kontrolü**: Güçlü şifre zorunluluğu
- **Hesap Kilitleme**: Çoklu hatalı girişte otomatik kilitleme
- **CAPTCHA Koruması**: Bot saldırılarına karşı koruma
- **IP Allowlist/Blocklist**: IP tabanlı erişim kontrolü
- **Yeni Cihaz Onayı**: Güvenilir cihazlar sistemi
- **Admin İşlemlerinde Yeniden Doğrulama**: Hassas işlemler için ek güvenlik
- **Şifre Değişiminde Oturum Kapatma**: Tüm cihazlardan çıkış
- **JWT Token Güvenliği**: Kısa ömürlü tokenlar ve refresh rotation
- **Brute Force Koruması**: Saldırı tespiti ve engelleme

### 🛡️ Gelişmiş Güvenlik
- **Audit Log**: Kullanıcı ve admin işlem kayıtları
- **Dosya Virüs Tarama**: Yüklenen dosyalar için ClamAV desteği
- **Zararlı Link Uyarısı**: Şüpheli linklerde uyarı sistemi
- **Mesaj Şifreleme (At-Rest)**: Veritabanında şifreli mesaj saklama
- **Anahtar Rotasyonu**: Düzenli şifreleme anahtarı yenileme
- **TLS Zorunlu**: Güvenli bağlantı gerekliliği
- **CSP Policy**: İçerik güvenlik politikası
- **CORS Whitelist**: Güvenli kaynak listesi
- **SQL Injection Koruması**: Veritabanı saldırılarına karşı koruma
- **XSS/HTML Sanitization**: Cross-site scripting koruması
- **CSRF Koruması**: İstek sahteciliği koruması
- **WebSocket Güvenliği**: Kısa ömürlü token'lar
- **Davet Linki Güvenliği**: Süreli ve tek kullanımlık linkler
- **Güvenlik Tarama Araçları**: SAST/DAST/Dependency tarama

### 👥 Sosyal Özellikler
- **Arkadaş İsteği Notu**: İstek gönderirken mesaj ekleme
- **Favori Arkadaşlar**: Önemli kişileri favorilere ekleme
- **Arkadaş Etiketleri**: İş, oyun, ekip gibi kategoriler
- **Kullanıcı Raporlama**: Sorunlu kullanıcıları bildirme

### 💬 Mesajlaşma Özellikleri
- **Mesaj Düzenleme**: Gönderilen mesajları düzenleme
- **Mesaj Silme/Geri Alma**: Mesajları kaldırma veya geri çekme
- **Mesaj Sabitleme**: Önemli mesajları üste sabitleme
- **Mesaj İletme (Forward)**: Mesajları başka sohbetlere iletme
- **Yıldızlı Mesajlar**: Önemli mesajları işaretleme
- **Link Önizleme**: URL paylaşımlarında otomatik önizleme
- **Sesli Mesaj**: Ses kaydı gönderme
- **Anket Oluşturma**: Sohbet içi anket sistemi

### 🎤 Sesli Arama Özellikleri
- **Adaptif Bitrate**: Bağlantı kalitesine göre otomatik ayarlama
- **Kalite Göstergesi**: Paket kaybı ve kalite durumu
- **Echo Cancellation**: Yankı engelleme
- **Noise Suppression**: Arka plan gürültü azaltma
- **Auto Gain Control**: Otomatik ses seviyesi ayarı
- **Push-to-Talk**: Bas-konuş modu
- **Deafen**: Kendini sağır yapma
- **Voice Activation**: Ses algılama eşiği
- **Bekleme Odası (Lobby)**: Aramaya katılmadan önce bekleme

---

## 🔧 Teknik İyileştirmeler
- Electron tabanlı masaüstü uygulaması
- WebSocket ile gerçek zamanlı iletişim
- PostgreSQL veritabanı desteği
- Modüler ve genişletilebilir mimari
- Responsive tasarım
- Offline-first yaklaşımı

---

## 📦 Kurulum

### Windows
1. `ChatFlow-Setup-1.0.0.exe` dosyasını indirin
2. Kurulum sihirbazını takip edin
3. Uygulamayı başlatın ve hesap oluşturun

---

## 🐛 Bilinen Sorunlar
- Grup sesli aramaları henüz tam desteklenmiyor
- Mobil uygulama geliştirme aşamasında

---

## 📝 Notlar
- İlk kurulumda tüm ayarları gözden geçirmenizi öneririz
- 2FA'yı aktifleştirerek hesabınızı daha güvenli hale getirin
- Geri bildirimlerinizi bekliyoruz!

---

**Teşekkürler!** 🙏

ChatFlow ekibi olarak, güvenli ve kullanıcı dostu bir iletişim deneyimi sunmak için çalışmaya devam ediyoruz.
