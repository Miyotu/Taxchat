# taxchat - Professional Chat Application

<div align="center">
  <img src="client/assets/images/logo.png" alt="taxchat Logo" width="120">
  <h3>Modern Masaüstü Sohbet Uygulaması</h3>
  <p>Electron + Node.js + MariaDB ile geliştirilmiş profesyonel iletişim platformu</p>
  <p>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License"></a>
    <a href="SECURITY.md"><img src="https://img.shields.io/badge/security-policy-green.svg" alt="Security Policy"></a>
    <a href="CODE_OF_CONDUCT.md"><img src="https://img.shields.io/badge/code%20of%20conduct-Contributor%20Covenant-5e0d73.svg" alt="Code of Conduct"></a>
  </p>
</div>

## 🚀 Özellikler

### 💬 Mesajlaşma
- Gerçek zamanlı birebir mesajlaşma
- Grup sohbetleri (Premium'da 100+ üye)
- Emoji, GIF ve sticker desteği
- Mesaj düzenleme ve silme
- Okundu/İletildi bildirimleri
- Dosya paylaşımı (resim, video, ses, belge)
- Sesli mesaj gönderme

### 👥 Grup Özellikleri
- Özelleştirilebilir rol sistemi
- Üye yönetimi (ekleme, çıkarma, yasaklama)
- Rol bazlı izinler (JSON formatında)
- Grup avatarı ve açıklaması

### 📞 Arama Özellikleri
- Sesli aramalar
- Görüntülü aramalar
- Ekran paylaşımı
- Grup aramaları (sınırsız katılımcı)

### ⭐ Premium Üyelik Sistemi

| Özellik | Free | Basic | Pro | Ultimate |
|---------|------|-------|-----|----------|
| Grup Üye Limiti | 10 | 50 | 100 | Sınırsız |
| Dosya Boyutu | 25MB | 100MB | 500MB | 2GB |
| Ekran Paylaşımı | ❌ | ✅ | ✅ | ✅ |
| Sesli Mesaj | ❌ | ✅ | ✅ | ✅ |
| Özel Temalar | ❌ | ❌ | ✅ | ✅ |
| Öncelikli Destek | ❌ | ❌ | ❌ | ✅ |

### 🎨 Temalar
- **Dark Mode** - Göz yormayan karanlık tema
- **Light Mode** - Aydınlık modern tema
- **Purple Mode** - Şık mor tonları

## 📋 Gereksinimler

- Node.js 18.x veya üzeri
- MariaDB 10.x veya MySQL 8.x
- npm veya yarn

## 🛠️ Kurulum

### 1. Projeyi Klonlayın
```bash
git clone https://github.com/Miyotu/taxchat.git
cd taxchat
```

### 2. Veritabanını Oluşturun
```bash
# MariaDB/MySQL'e giriş yapın
mysql -u root -p

# Veritabanını oluşturun
CREATE DATABASE taxchat CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

# Schema'yı yükleyin
USE taxchat;
SOURCE database/schema.sql;
```

### 3. Ortam Değişkenlerini Ayarlayın
```bash
# .env.example dosyasını kopyalayın
cp .env.example .env

# .env dosyasını düzenleyin
nano .env  # veya herhangi bir editör
```

### 4. Server Bağımlılıklarını Yükleyin
```bash
cd server
npm install
```

### 5. Client Bağımlılıklarını Yükleyin
```bash
cd ../client
npm install
```

## 🚀 Çalıştırma

### Development Modu

**Server'ı başlatın:**
```bash
cd server
npm run dev
```

**Client'ı başlatın (yeni terminal):**
```bash
cd client
npm start
```

### E-posta ve hCaptcha yapılandırması

Kayıt doğrulama ve şifre sıfırlama e-postalarının gerçekten gönderilebilmesi için proje kökündeki `.env` dosyasında SMTP bilgileri bulunmalıdır. `.env.example` içindeki `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` ve `PUBLIC_API_URL` alanlarını doldurun. Zoho kullanılıyorsa normal hesap şifresi yerine uygulamaya özel şifre kullanılması önerilir.

Kayıt akışındaki güvenlik modalı için `CAPTCHA_PROVIDER=hcaptcha`, `HCAPTCHA_SITE_KEY` ve `HCAPTCHA_SECRET_KEY` değerlerini tanımlayın. Sunucu `server` klasöründen başlatılsa bile kök `.env` dosyasını otomatik olarak yükler.

### Reverse proxy yapılandırması

Node sunucusunun önünde aynı makinede çalışan Nginx, IIS veya Caddy varsa `TRUST_PROXY=loopback` kullanın. Proxy ayrı bir container/ağ üzerindeyse `TRUST_PROXY` değerini güvenilen proxy IP/subnet listesiyle ayarlayın. Yalnızca bütün isteklerin tam olarak tek proxy üzerinden geldiği garanti ediliyorsa `TRUST_PROXY=1` kullanılmalıdır. Genel `trust proxy=true` kullanılmaz; aksi hâlde istemci tarafından gönderilen `X-Forwarded-For` değeri güvenilir kabul edilebilir.

### Production Modu

**Server:**
```bash
cd server
npm start
```

**Client build:**
```bash
cd client
npm run build
```

## 📁 Proje Yapısı

```
taxchat/
├── client/                    # Electron Frontend
│   ├── assets/               # Statik dosyalar
│   │   ├── fonts/
│   │   └── images/
│   ├── src/
│   │   ├── css/              # Stiller
│   │   │   ├── themes/       # Tema dosyaları
│   │   │   └── *.css         # Component stilleri
│   │   ├── js/               # JavaScript dosyaları
│   │   └── pages/            # HTML sayfaları
│   ├── main.js               # Electron ana işlem
│   └── package.json
│
├── server/                    # Node.js Backend
│   └── src/
│       ├── config/           # Yapılandırma
│       ├── controllers/      # İş mantığı
│       ├── middleware/       # Ara yazılımlar
│       ├── models/           # Sequelize modelleri
│       ├── routes/           # API rotaları
│       ├── socket/           # Socket.IO handlers
│       └── app.js            # Express uygulaması
│
├── database/
│   └── schema.sql            # Veritabanı şeması
│
├── .env.example              # Örnek ortam değişkenleri
├── .gitignore
└── README.md
```

## 🔌 API Endpoints

### Kimlik Doğrulama
- `POST /api/auth/register` - Kayıt ol
- `POST /api/auth/login` - Giriş yap
- `POST /api/auth/refresh` - Token yenile

### Kullanıcılar
- `GET /api/users/profile` - Profil bilgisi
- `PUT /api/users/profile` - Profil güncelle
- `POST /api/users/avatar` - Avatar yükle
- `GET /api/users/search` - Kullanıcı ara
- `POST /api/users/:id/block` - Kullanıcı engelle

### Sohbetler
- `GET /api/chats` - Sohbet listesi
- `POST /api/chats` - Yeni sohbet oluştur
- `GET /api/chats/:id/messages` - Mesajları getir
- `POST /api/chats/:id/messages` - Mesaj gönder
- `PUT /api/messages/:id` - Mesaj düzenle
- `DELETE /api/messages/:id` - Mesaj sil

### Gruplar
- `POST /api/groups` - Grup oluştur
- `PUT /api/groups/:id` - Grup güncelle
- `POST /api/groups/:id/members` - Üye ekle
- `DELETE /api/groups/:id/members/:userId` - Üye çıkar
- `POST /api/groups/:id/roles` - Rol oluştur
- `PUT /api/groups/:id/roles/:roleId` - Rol güncelle

### Premium
- `GET /api/premium/plans` - Plan listesi
- `POST /api/premium/subscribe` - Abone ol
- `DELETE /api/premium/cancel` - Abonelik iptal

## 🔌 Socket Events

### Client → Server
- `join-room` - Sohbete katıl
- `leave-room` - Sohbetten ayrıl
- `send-message` - Mesaj gönder
- `typing` - Yazıyor bildirimi
- `initiate-call` - Arama başlat
- `accept-call` - Aramayı kabul et
- `end-call` - Aramayı sonlandır

### Server → Client
- `new-message` - Yeni mesaj
- `message-updated` - Mesaj güncellendi
- `message-deleted` - Mesaj silindi
- `user-typing` - Kullanıcı yazıyor
- `user-online` - Kullanıcı çevrimiçi
- `user-offline` - Kullanıcı çevrimdışı
- `incoming-call` - Gelen arama
- `call-accepted` - Arama kabul edildi
- `call-ended` - Arama sonlandı

## 🛡️ Güvenlik

- JWT tabanlı kimlik doğrulama
- Bcrypt ile şifre hashleme
- Rate limiting
- CORS koruması
- Helmet güvenlik başlıkları
- Input validation
- XSS koruması

## 🌐 Web Sürümü

Web sitesi ve tarayıcı istemcisi, API ile aynı Express sunucusundan yayınlanır. Sunucuyu başlattıktan sonra `http://localhost:3000` adresini açın.

Başlıca rotalar:

- `/` — ürün ana sayfası
- `/download`, `/help`, `/safety`, `/status` — ürün ve destek sayfaları
- `/terms`, `/privacy`, `/cookies`, `/guidelines` — yasal ve topluluk sayfaları
- `/login`, `/register`, `/app`, `/settings`, `/call` — tarayıcı istemcisi
- `/download/windows` — `client/dist` içindeki en güncel AethroWire Windows kurulum paketi

Web istemcisi Electron ile aynı arayüz dosyalarını kullanır. Electron deposu ve pencere API'leri tarayıcıda `localStorage`, Web Notifications ve standart medya API'leriyle uyumlu hale getirilir.

### Sunucuyu tek klasör olarak dağıtma

Üretim sunucusuna yalnızca `server` klasörü gönderilecekse önce web paketini sunucunun içine kopyalayın:

```bash
cd server
npm run web:sync
```

Bu komut gerekli sayfaları ve statik dosyaları `server/public/client` altına, mevcut Windows kurulum paketini ise `server/public/downloads` altına yerleştirir. Üretilen web paketi Git'e eklenmez. Bu komutu, `client` klasöründe dağıtmak istediğiniz sürüm varken çalıştırın ve ardından `server` klasörünü üretilen dosyalarla birlikte dağıtın.

Sunucu varsa gömülü `server/public/client` paketini, aksi halde yanındaki `client` klasörünü kullanır. Gerekirse özel bir konum `WEB_CLIENT_PATH`, indirme paketlerinin konumu ise `DOWNLOADS_PATH` ortam değişkeniyle belirtilebilir.

### Windows otomatik güncellemeleri

Windows sürümü için `client` klasöründe `npm run build:win -- --x64 --publish never` komutunu çalıştırın. `client/dist` içindeki kurulum dosyasını ve eşleşen `.blockmap` dosyasını canlı sunucunun `server/updates` klasörüne koyun. Kurulum dosyasının adı, `latest.yml` içindeki `files[0].url` ile eşleşmelidir. En son `latest.yml` dosyasını yükleyin.

Paketli istemci güncellemeleri `https://api.aethrowire.com/updates/latest.yml` adresinden kontrol eder. Eski GitHub adresine bağlı kurulumlar yeni kurulum dosyasıyla bir kez elle güncellenmelidir.

## 📝 Lisans

Bu proje MIT lisansı altında lisanslanmıştır. Daha fazla bilgi için [LICENSE](LICENSE) dosyasına bakın.

## 🤝 Topluluk ve Güvenlik

- Güvenlik açıklarını herkese açık issue açmadan [güvenlik politikası](SECURITY.md) üzerinden bildirin.
- Katılım sağlamadan önce [davranış kurallarını](CODE_OF_CONDUCT.md) inceleyin.

## 👨‍💻 Geliştirici

taxchat, modern web teknolojileri kullanılarak geliştirilmiş bir masaüstü sohbet uygulamasıdır.

---

<div align="center">
  <p>⭐ Bu projeyi beğendiyseniz yıldız vermeyi unutmayın!</p>
</div>
