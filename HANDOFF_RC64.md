# DentAYA 1.0.0-rc.64 geliştirme devri

## Kaynak ve kapsam

Masaüstü deposu `hzsams/dentaya-rc47`, çalışma dalı `codex/rc64-phase1`. Başlangıç RC62 ve tam commit `5dc533b3713faa87c541ef9eccd5b130c4f1cbfc`. Erişilebilen depo dallarında veya çalışma paketinde ayrı RC63 kaynak durumu bulunamadı. `devir-2026-10-28-rc62-wip` ve eski devir dosyaları tarihsel referans olarak kullanıldı. DentAYA web deposu bu çalışmanın dışında.

Faz 1 kararları için en son RC64 ana talimatı esas alındı. Kaynak sürümünün artırılması, tamamlanmamış kabul maddelerini kapatmaz. Tam commit listesi için `git log --oneline 5dc533b..HEAD`, dosya dökümü için `git diff --name-status 5dc533b..HEAD`.

Node 24.19.0 ve npm 11.9.0 ile çalışıldı. Kilit dosyasındaki Electron 44.4.5, Next.js 16.3.8, React 19.3.0, Three.js 0.186.0, TypeScript 5.9.3, Supabase JS 2.116.0 ve Electron Builder 26.15.3 korundu. Yeni npm bağımlılığı yok.

## Masaüstü, kimlik ve kurumlar

- Oturumsuz başlatma `/login`. Kayıt `/register`, şifre sıfırlama `/auth/recovery`. E-posta doğrulama ve sıfırlama mevcut Supabase servislerini kullanır. Hatırlanmayan oturum pencere kapsamlı depoda tutulur. Kurtarma oturumu ayrı depolanır. Demo ve Yerel AYA Electron uygulama menüsünden ayrı yüzeylere açılır. Eğitim senaryoları klinik hasta tablosuna yazılmaz.
- Kurum seçimi `/workspace-entry`. Birden fazla geçerli üyelikte son seçim kullanıcıya göre saklanır. Geçerli tercih yoksa seçim ekranı açılır. Kurum değişiminde modül ve AYA bağlamı yeniden yüklenir.
- Ana Sayfalar `/clinic`, `/lab-home`, `/academic`, `/logistics`. Laboratuvar İş Yöneticisi `/lab`. Akademik Ana Sayfa mevcut izinli eğitim taramalarını kullanır. Öğrenci ve araştırma kayıt yönetimi ayrı tamamlanacak.
- Masaüstü görsel temeli `desktop-shell.css` ve `workspace-rc64.css`. Kompakt sol panel, klavyeden modül arama, kuruma göre rotalar, gerçek Electron pencereleri ve kaydedilen pencere yerleşimi. Sürüm adayı Türkçe ve İngilizce yeni bölüm kopyalarıyla gelir. Mevcut dil paketleri korunur. Yeni tüm metinler için diğer dillerde editoryal doğrulama gerekiyor.
- Klinik CAD erişimi arayüzde, istemci rota kapısında, Electron pencere ve AYA IPC kapısında ve kuruma göre Supabase yazma kurallarında sınırlandırılır. WebContents bağımsız doğrulanır. Sunucu kimlik belirtecini doğrulayıp etkin üyelik ve rolü okur. CAD yalnız laboratuvarda yetkili rollerle açılır. Klinik SCAN ve ilgili klinik inceleme erişimi korunur. Eğitim CAD ve yetkili akademik veri seti entegrasyonu açık.
- Randevular mevcut klinik verisiyle haftalık ve günlük kontrol, hasta/işlem arama, durum filtresi ve 30 dakikalık boşluklar içerir. Çakışma aynı kurum ve hastanın etkin kayıtları için sunucuda denetlenir. Şema ayrı hekim alanı ve hekim çalışma saatleri içermiyor. Canlı klinik verilerindeki eski demo kayıtları ekranlarda filtrelenir.

## DentAYA Logistics

Bağımsız ana görünüm, görevler, alım, teslimat, rota ve geçmiş aynı gönderi kaydını kullanır. Kuryeye atanan kayıtlar ile yönetici görünümü ayrılır. Aynı lojistik kurumunda farklı kuryenin kayıt, kanıt ve telemetri erişimi RLS ile sınırlandırılır. Mevcut durum geçişleri eşzamanlı işlemde beklenen önceki durumla doğrulanır. Gönderi olayları ve teslimat kanıtı saklanır. Gerçek kaydedilmiş koordinat ve harita sağlayıcısı verisiyle çalışır.

Mevcut altı durumlu şema sürüyor. İstisna ve iade geçişlerinin tamamı ve bağımsız alıcı onayı açık. Mobil arka plan konum altyapısı ve gerçek sağlayıcı anahtarlarıyla uçtan uca GPS doğrulanmadı. Kurye kayıtlarında sağlık ayrıntıları kullanılmaz. AYA Logistics yetkili görevlerin alım, taşıma ve günlük teslim toplamlarını okur.

`codex/rc64-kurye-onarimi`, hesap onarımı `de5a6ca` üzerine kurulan bakım dalıdır. Kurye alanında görev tablosu, durum şeridi ve gönderi ayrıntısı ortak ekrandadır. Gezinme sırasında eski arama ve durum filtresi sıfırlanır. Yenileme sürücü listesini de okur. Rota servisi yoksa kayıtlı adresten yol tarifi açılabilir. Hesap kapatma düğmesi ortak başlıkta bulunur ve uzak hesap sunucusunun yanıtı gecikirse yerel oturumu temizler.

Sürücü hesabı bağlama işlemi `20261207000100_rc64_driver_profile_link.sql` migration'ını gerektirir. Yerel PGlite testleri yönetici yetkisini, kurum izolasyonunu, tekrar gönderimde tek kayıt oluşmasını ve mevcut profil kimliğinin korunmasını denetler. Canlı veritabanına migration uygulanmadı. Yetkili yönetici Görev Atama görünümünden etkin kurye üyeliğini mevcut veya yeni bir sürücü profiline bağlayabilir.

Kurye menüsündeki Gönderi notları, tamamlanan görevlerde kaydedilmiş teslimat notlarını gösterir. Sorgular seçili lojistik kurumunu ve kurye hesabında atanmış sürücü kimliğini uygular. Ekran yalnız gönderi referansı, not ve kayıt zamanını okur.

Bakım doğrulamaları `node scripts/verify-logistics-browser.mjs`, `node scripts/verify-auth-browser.mjs`, `npm run verify:professional-shell-browser`, `npm run verify:migrations` ve `npm run verify:e2e` üzerinden yürütülür. Kurye tarayıcı ve Windows hesap testleri sentetik kayıt kullanır. Akademik başlangıç rehberi seçili kuruma bağlandı. Vaka içi CAD bağlantıları mevcut laboratuvar rol yetkisini izler.

## AYA Intelligence 2.0

Model Merkezi kurulu modelleri, çalışan motoru, belleği, işletim sistemi bellek miktarını ve mantıksal işlemci sayısını ayırt eder. Lite, Standard ve Advanced profilleri yanıt bütçesini sırasıyla 512, 1024 ve 1536 token önerir. Kullanıcı GGUF içe aktarabilir ve yerel Ollama modelini seçebilir. Ayrıntılı GPU/VRAM tespiti, karşılaştırmalı hız ölçümü ve geniş donanım kabulü açık.

| Aday | Model dosyası | Lisans | Kabul durumu |
| --- | --- | --- | --- |
| Yönetilen temel | Qwen3 1.7B Q8_0, 1.834.426.016 bayt | Apache-2.0 | Sabit sürüm ve SHA-256. Önceki Windows davranış kabulü başarısız. |
| Deneysel | Qwen3.5 4B Q4_K_M, 2.740.937.888 bayt | Apache-2.0 | Aday listesinde. Önceki Windows davranış kabulü başarısız. |

Kesin sürümler, indirme bağlantıları ve SHA-256 değerleri `electron/aya/model-catalog.json` içindedir. Yönetilen motor llama.cpp b9380 tabanlıdır. Model dosyaları uygulama kaynak ve Setup içeriğinden ayrı kalır. RC62 commit `5dc533b` üzerinde aynı Windows iş akışında iki aday da 9 çağrıyı tamamladı ve sekiz davranış kontrolünde başarısız oldu. 4B CAD deneyi kabuk önerisini tamamlayamadı. RC64’te bu sonuçlar ölçülmüş geçmiş veri olarak korunur. Model çalışma ve paket durumu ayrı değerlendirilir. [RC62 Windows çalışması](https://github.com/hzsams/dentaya-rc47/actions/runs/46123496647)

- **Memory.** Yerel konuşma, taslak ve içe aktarılan not anahtarları kullanıcı ve kurum kapsamına bağlıdır. Kurum geçişi eski işlem içi taslakları ve bekleyen bağlamı geçersiz kılar. Eski kapsamsız geçmiş yerel kullanım için korunur. Kurum belgelerini ortak bilgiye taşıma ve kurumsal senkronizasyon kapsam dışındaki mevcut eksiklerdir.
- **Knowledge Engine.** Mevcut 1.008 Türkçe soru-cevap kaydı ve 500 kaynaklı dental bilgi kullanılabilir. Uzun konuşma bütçesi, kaynak sıralaması ve belge talimatlarının veri olarak ele alınması devam eder. 10.000 doğrulanmış kayıt, kapsamlı yerel embedding/RAG, Vision, Voice ve istenen belge biçimlerinin tümü açık.
- **Action Engine.** Ana pencere seçili kurumun doğrulanmış rolünden izinli modül listesini üretir. Yanıttaki ekran açma eylemi bu listeye karşı süzülür ve kullanıcı tıkladığında rol yeniden denetlenir. Randevu eylemi yalnızca onaylı boş taslak açar. Klinik randevu ve kurye özetleri Supabase üzerinden sayım yapar. Mevcut CAD tipli araçları proje, FDI, aşama ve revizyon denetimine tabidir. Mevcut modelin gerçek CAD çıktısı doğrulanmadığı için otonom restorasyon, kusursuz 3B tasarım ve bütün iş akışlarının yönetimi açık.

## CAD, SCAN ve kimlik

`codex/rc64-cad-calismasi` dalı, kurye onarımını içeren `3202713` üzerine kuruldu. CAD vaka seçimi, iş tanımı, etkin aşama ve kayıt durumu kendi üst çubuğunda bulunur. Sol bölmede katman görünürlüğü ve yüzde değerleri, model görünümü ve diş seçimi bir aradadır. Kamera ile analiz araçları sahnenin alt kenarındadır. Araçlar paleti açıkken sahne çalışır, aynı CAD komutlarını kullanır ve kullanıcı paleti konumlandırabilir. Doğal ve Seramik görünümler, restorasyon yüzeyindeki ayrıntıyı belirginleştiren kamera yönüne bağlı aydınlatma kullanır. Bu görünüm tercihleri kayıtlı mesh geometrisini değiştirmez.

Karşılaştırma ekranları aynı sentetik FDI 46 restorasyonu üzerinde alınır. Yerel denetimler `verify:cad-panel`, `verify:cad-display`, `verify:cad-guided-browser` ve `verify:cad-restoration-browser` ile yürütülür. 4K tarayıcı görüntüsü, fiziksel Windows DPI veya klinik üretim kabulü yerine geçmez.

- CAD Araçlar paneli sahne içinde açılır. Arama, aşama filtresi, sürükleme, boyutlandırma, sabitleme, seçili araç ve ESC davranışını mevcut CAD komut yönlendirmesiyle kullanır. Manuel modelleme, geri alma ve kayıt akışı önceki CAD motoruyla çalışır. Geometri ve implant üretim kabulü açık.
- SCAN üst çene, alt çene ve kapanış aşamalarını kullanır. Klinik ve laboratuvar kayıtlarına seçili kurum yetkisi uygulanır. Klinik vaka bağlamında CAD yerine vaka teslim adımı sunulur. Fiziksel tarayıcı ve klinik tarama doğrulaması açık.
- `/tooth-setup-preview` ayrı prototip. 32 FDI bağımsız seçilebilir. 28 atlas geometrisi ve dört temsilî üçüncü molar kullanır. İzinsiz üretim entegrasyonu yapılmadı. Mevcut form kütüphanesi korunur. Prototip parametreleri üretim geometrisine uygulanmaz.
- Logo seçicisi 12 ailede onar tasarım, toplam 120 mevcut benzersiz simge geometrisi, açık/koyu önizleme, favoriler, son kullanılanlar ve seçimi saklama sunar. SVG, PNG, Windows ICO ve yüksek çözünürlüklü PNG çıktıları mevcut. Koleksiyondaki yazı markası ortak. İmzalı EXE ve yükleyici simgesi paketleme sırasında belirlenir.

## Doğrulama ve dağıtım

### RC64 hesap ve açılış onarımı

`codex/rc64-account-recovery` dalı, RC64 hesap tanılama kaynağı `31f4b8d` üzerinden geliştirildi. Paketli Electron, kendi Next.js sunucusunun kimliğini doğruladıktan sonra giriş penceresini açar. Sunucunun beklenmedik kapanmasından sonra açık pencereler korunur ve tek yeniden başlatma denemesi yapılır. Yerel adres, uygulama kimliği ve kullanıcı veri dizini korunur.

Yükleyicide hesap ayarları yoksa uygulama, `%LOCALAPPDATA%\DentAYA\Builds` altındaki en yeni geçerli tamamlanmış RC64 derlemesinin Supabase proje adresini ve istemci anahtarını okur. Derleme dosyalarına yazılmaz. Hesap istekleri paketli DentAYA’nın doğrulanmış ana penceresinden yalnızca belirlenmiş Auth uçlarına iletilir. `node --import tsx --test scripts/verify-desktop-account-recovery.mjs` ve `node --test scripts/verify-desktop-server.cjs scripts/verify-native-account-transport.cjs` yerel denetimlerdir. Windows iş akışı gerçek NSIS içeriğinden Electron’u başlatır ve örnek hesap sunucusuna tek kayıt isteği gönderildiğini doğrular. Canlı kayıt ve e-posta teslimatı ayrıca doğrulanmalıdır.

PGlite migration ve E2E testleri yerel, kurgusal kayıtlarla yürütülür. Klinikten laboratuvara vaka/SCAN/CAD, kurye atama, teslimat kanıtı, kurumlar arası erişim, davet ve aynı kurumda kurye izolasyonu bu kapsamdadır. Chromium ekran görüntülerinde test verileri kullanılır. Yerel takvim ve tarih biçimlendirmesi Chromium’da sınanır. Chromium 4K görüntü alanı Windows DPI doğrulaması yerine geçmez.

Temel komutlar `npm run verify`, `node --test scripts/verify-workspace-authority.cjs`, `npm run verify:migrations`, `npm run verify:e2e`, `npm run verify:source-integrity`. Görsel fixture komutları `node scripts/verify-auth-browser.mjs` ve `node --import tsx scripts/verify-tooth-setup-preview.mjs`. Bu değişikliklerde üretim veritabanına migration uygulanmadı.

Windows kaynak paketinde `DENTAYA_GUNCELLE_DERLE.cmd` dosyasını çalıştır. CMD aynı klasördeki `.env.local` dosyasını kullanır. Dosya yoksa, çalışan DentAYA projesindeki `.env.local` dosyasını seçmek için Windows dosya seçicisini açar. Seçilen dosya yalnızca `%LOCALAPPDATA%\DentAYA\Builds` içindeki geçici derleme klasörüne kopyalanır. Supabase proje URL’si ve publishable veya eski anon anahtarı, bağımlılıklar kurulmadan ve Next.js standalone ile NSIS derlemesi yapılmadan önce doğrulanır. Hedef `DentAYA-Setup-1.0.0-rc.64.exe`. CI kaynak manifestini, gerçek Windows çıktısını ve temiz profilde açılışı doğrular. Hesap sunucusuna bağlı paket için mevcut DentAYA Supabase proje değerleri gerekir.

## Geri dönüş

Masaüstü dalını dağıtımdan önceki `5dc533b` kaynağına ya da onaylanmış önceki Windows paketine yönlendir. Windows kullanıcı verisi, model ağırlıkları ve yerel kurtarmaları taşıyan `%APPDATA%\DentAYA-Desktop` dizinini kaldırma. Üretim şeması uygulaması ayrı bir adımdır. Yeni çoklu üyelik ve gönderi olayları yazıldıktan sonra eski şemaya otomatik dönüş veri kaybı yaratabilir. Şema dönüşü ancak ilgili ortam yedeği ve veri uyumluluğu kontrol edildikten sonra değerlendirilir.

## RC64 masaüstü arayüzleri

Başlangıç `fa8293cacf0a4753d67c914a5d2f3b27b227ac57`, geliştirme dalı `codex/rc64-masaustu-arayuzleri`. Kullanıcı uygulamanın tamamının ekran ekran yeniden tasarlanmasını istedi. Ortak katman, Segoe UI, nötr Studio renkleri, ince pencere sınırları, kompakt navigasyon, durum şeridi ve klavye erişimini tanımlar. Her modül kendi çalışma düzenini taşır. Studio kimliği aynı ayar anahtarıyla yeni nötr renkleri alır. Diğer paletler ve kullanıcı seçimleri korunur.

- Oturum açma, hesap oluşturma, şifre kurtarma, davet ve kurum seçimi bağımsız masaüstü formları. Klinik ana sayfası, randevu çizelgesi ve hasta kayıt/detay ekranı ayrı iş akışları.
- İş Yöneticisi, laboratuvar üretim ana sayfası, vaka listesi ve vaka düzenleyicisi, laboratuvar ağı ve akademik eğitim çalışma alanı kendi kayıt ve ayrıntı düzenlerini kullanır.
- DentAYA Logistics görev, alım, teslimat, rota, geçmiş ve atama görünümlerinde ortak yetkili veri akışını kullanır. Finans, operasyon, bildirim ve ekip ekranları kayıt tabloları ve bağlama özgü işlem alanlarıyla çalışır.
- CAD model bölgesi bitişik görünürlük/parametre bölmeleriyle çevrelenir. Araç paleti, görünürlük, yerleştirme ve kayıt davranışları mevcut CAD işlevlerini kullanır. SCAN çene sekmeleri, dosya komutları ve canlı model önizlemesini önceliklendirir. Form Kütüphanesi seçili formun önizlemesi ile bir dosya listesi sunar. Diş Tanımı önizlemesi mevcut prototip adresinde durur.
- AYA konuşma kaydı, düzenleyici ve isteğe bağlı bilgi bölmesiyle çalışır. Ayarlar tek seçili özellik alanına ve ayrı model, dil, ses ve logo kontrollerine sahip. Mesajlar, Forum, demo/eğitim, doğrulama, başlangıç rehberi, yükleme ve hata ekranları da yeniden düzenlendi.

`node scripts/verify-rc64-desktop-surfaces.mjs` gerçek arayüzü yerel Chromium üzerinde örnek üyelik ve veri istekleriyle tarar. İsteğe bağlı `DENTAYA_SCREENSHOT_DIR` çıktıları PNG ve JSON. Fixture sunucusu `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321` ve bir sentetik istemci anahtarıyla çalıştırılır. Varsayılan yerel adres `http://127.0.0.1:3078` ve `DENTAYA_DESKTOP_BASE_URL` ile değiştirilebilir. 601 ve 608 eğitim meshlerinin kaynağı ve lisansı `public/training-scans/provenance.json` içindedir. Klinik kabul, canlı hesap servisi, fiziksel Windows DPI ve gerçek AYA çıkarımı bu görsel testin kapsamı dışındadır. Windows paketleme ve çıkarılan uygulamanın açılışı ayrı CI kaydında doğrulanır. Donanımlı makinede geri dönüş için başlangıç commit'inden alınan önceki RC64 paketi ve mevcut tek CMD derleme yolu kullanılabilir.

## RC64 CAD İş Merkezi, tam ekran tasarım ve görsel bakım

Başlangıç `d24371f3d2dad0a1439e93afa62a8008eafa099c`, geliştirme dalı `codex/rc64-cad-is-merkezi`. Mevcut kurum ana sayfalarının düzeni kullanılır. Giriş ekranı marka ve form bölümlerine ayrıldı. Marka bölümü dar pencerede formun üzerinde yer alır. Windows giriş penceresi çalışma alanına sığdığı sürece 866 × 660 mantıksal piksel açılır. Kayıt ve şifre kurtarma akışları mevcut kimlik servisini kullanır.

- `/design` ve `/cad` iş listesine açılır. CAD İş Merkezi seçili laboratuvarın vakalarını sayfalı getirir. Arama, kaydedilmiş tasarımlar, yeni tasarıma uygun vakalar ve seçili işin ayrıntıları mevcut tablolardan okunur. Bir vaka seçmek proje yazmaz. Yeni proje ancak kullanıcı ilgili eylemi seçtiğinde açılır. `/design?case=<UUID>` ve `/cad?case=<UUID>` yetkili vaka için doğrudan tasarım bağlantısıdır. Bulunmayan vaka başka bir vakayı açmaz. Klinik rolü CAD erişimi alamaz.
- Electron, yetkili CAD tasarımı için tam ekran çalışma penceresi açar ve iş listesini ana pencerede tutar. Pencereye özel oturum kullanan hesap, aynı pencerede tam ekrana geçer ve iş listesine dönüşte önceki pencere durumuna döner. CAD erişimi doğrulanmış üyeliğe, pencereye ve uygulama adresine bağlıdır. Tasarım açıkken iş listesinden ikinci vaka açma isteği kayıt korumasına tabidir. Kaydet ve Çık başarısızsa editör açık kalır. İş Merkezi yeniden odaklandığında proje durumlarını tazeler.
- CAD'in koyu araç çubukları, mavi-gri sahnesi, içeri alınmış katman ve modelleme paletleri ile sağ komut şeridi geri getirildi. SCAN'da üst çene, alt çene ve kapanış sahnenin üstünde, dosya ve düzenleme araçları solda, görünüm kontrolleri sahnenin altında bulunur. SCAN tarayıcı deneyi CC BY 4.0 lisanslı 608 eğitim taramasını kullanır. Bu değişiklik görsel ve iş akışı bakımıdır. Geometri motoru, varsayılan klinik form ve model ağırlıkları aynı kaynak üzerinden çalışır.
- `node scripts/verify-cad-job-center-browser.mjs` ekranı, projelerin yalnız açık kullanıcı isteğiyle açılmasını, kayıt hatasını, vaka ve kurum sınırını gerçek Chromium uygulamasıyla sınar. `node scripts/verify-scan-studio-browser.mjs` ve `node scripts/verify-auth-browser.mjs` WebGL, SCAN aşamaları ve hesap akışını sentetik kayıtlarla sınar. SCAN Full HD, 2560 × 1440, 4K ve 1,25 cihaz ölçeğinde kontrol edildi. `npm run verify:desktop-language` Electron pencere ve yeniden yönlendirme sözleşmesini taklit edilen Electron ortamında sınar. Gerçek Electron 44.4.5 ve Xfwm ile 1920 × 1080 ve 3840 × 2160 sanal ekranlarda tam ekran pencere, kayıt koruması, İş Merkezi’ne dönüş ve pencereye özel oturum toplam sekiz kontrolü geçti. Yerel hesap yetkisi ve test belgesi sentetiktir. Çalıştırılan Windows paketi ve gerçek test kapsamı GitHub Actions çıktısında yer alır. Fiziksel tarayıcı ve fiziksel Windows DPI bu çalışmada ölçülmedi.
- Yeni CAD İş Merkezi etiketleri 45 mevcut dil paketine eklendi. Paket hedefi `DentAYA-Setup-1.0.0-rc.64.exe` ve GitHub Actions çıktı adı `DentAYA-RC64-CAD-Is-Merkezi`. Tek CMD derleme akışı aynı. Geri dönüşte `d24371f` kaynağındaki önceki Windows paketini kullan ve uygulama veri klasörünü koru.
