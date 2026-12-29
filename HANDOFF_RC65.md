# DentAYA 1.0.0-rc.65 geliştirme devri

## Kaynak ve durum

- Masaüstü deposu [hzsams/dentaya-rc47](https://github.com/hzsams/dentaya-rc47/tree/codex/rc65-masaustu-cad), dal `codex/rc65-masaustu-cad`. Başlangıç noktası `codex/rc64-cad-is-merkezi` dalındaki `4519eea682cdaacf66ae632e66ea039ccede5585`. RC64 dalı ve internet sitesi korunuyor.
- Önceki devir kayıtları ve `HANDOFF_RC64.md` incelendi. `DentAYA_RC65_Master_Prompt_v2.md` erişilebilen dosyalarda bulunamadı. Çalışma, kullanıcının mesajındaki kapsam ve mevcut proje kurallarıyla yürütüldü. Eksik belgenin kabul maddeleri açık kalıyor.
- Geliştirme adayıdır. Üretim veritabanına değişiklik uygulanmadı. Gerçek kurum hesabı, hasta verisi, cihaz erişimi veya üretim yetkisi kullanılmadı. Canlı klinik doğrulama yapılmadı.

### RC65 kapanış kontrolü

`2a3748ba` sonrasındaki değişiklikler AYA ile sınırlıdır. Kayıt hatası ve güncel kurtarma kopyası uygulamanın durumundan okunur. İşlem sonucu için aynı çalışma alanı ve veri sürümündeki başarılı araç kaydı gerekir. Öneri çalıştırmak için kullanıcı onayı gerekir. Hedefin kaldırılması diğer kararları silmez. CAD konuşması hesap, kurum, vaka, proje, tarama ve üniteye göre ayrılır.

Hedefli denetimler için `npm run verify:aya-agent`, `npm run verify:aya-natural`, `npm run verify:aya-state` ve `npm run verify:local-aya` kullanılır. Gerçek modellerin Windows kabulü için aynı commit'in iki ayrı `native-inference-report.json` raporunu ve kurulum kanıtlarını birlikte inceleyin. Aşağıdaki eski koşular yeni paketin kabul kaydı değildir.

### RC66 için ayrılan işler

- Yoğun çift çene geçiş sürelerini ve bellek tüketimini farklı donanımlarda yeniden ölçün. Eski eksik demo STL dosyasını ve dar pencerede araç geçişlerini ayrıca ele alın.
- Diğer görsel düzenlemeler ve ek model denemeleri RC65 kapsamı dışındadır. Diş Tanımı ayrı prototiptir. Kullanıcı onayı olmadan ana akışa bağlanmamalıdır.

### Önceki Windows ve yerel model kanıtları

[Windows koşusu 52306948804](https://github.com/hzsams/dentaya-rc47/actions/runs/52306948804), `c069d7209d95613899de452de8c9cf4cb29eb9fe` uygulama koduna aittir. Kurucu, model ve tarayıcı sonuçları ayrı değerlendirilir. Sonraki test betiği ve belge değişiklikleri için yeni bir derleme alındığında onun makbuzunu kullanın.

- Windows x64 üzerinde kaynak doğrulaması, NSIS kurulumu, kurulu EXE ve ASAR eşleşmesi, temiz profille açılış ve kaldırma başarılı. Bu koşunun EXE özeti SHA-256 `7c354a7c9e60c52924b7d765a00145476b6292ea9e2969085537cfdc548c807e`. Gerçek kurum bağlantısı ve mevcut kullanıcı profilinin yerinde yükseltmesi denenmedi.
- Yönetilen Qwen3 1.7B Q8_0, 17 otomatik davranış kontrolünü geçti. Kimlik kontrolünde DentAYA içindeki AYA eşleşmesi yeterli sayılmış. Hedef temizlendiğinde kararlar içinde benzer bir cümle kalmış. Bu sonuçlar insan değerlendirmesi gerektiriyor.
- Deneysel Qwen3.5 4B Q4_K_M, 17 ölçütten 14'ünü geçti ve iş akışının genel sonucu başarısız oldu. Planı gerçekleşmiş işlem gibi aktardı. Başarısız kayıt ve korunan yerel kopyayı yanıtında atladı. Bu model varsayılan değildir.
- Ayrı 4K WebGL2 denemesinde yerel modelin önerdiği kabuk ve ardından geometri kontrolü ayrı ayrı onaylandı. Sentetik vakadaki 16.800 üçgenli kapalı kabuğun ofseti 0,90 mm, hedefi 0,80 mm, tahmini ölçümü 0,57 mm. Karşı çene olmadan kapanış doğrulanamaz.

### Tekrarlanabilir masaüstü testleri

- `node scripts/verify-cad-job-center-browser.mjs` varsayılan olarak 608 STL'yi okur. `--ply` seçeneği renkli sentetik yüzeyde Giriş ekseni bölümünü açar, alt kesim haritasından doğal görünüme geçer ve malzeme durumunu sınar. Köşe renklerinin özgün dizisi ayrıca `verify:cad-dense` ile denetlenir.
- Uzman CAD ve inceleme testlerinde iki gerçek tarama varsayılandır. `DENTAYA_SMALL_SCAN=1` yalnız arayüz denetimi için sağlam demo dosyasını iki ayrı istekle yükler. Bu ayar gerçek iki çene veya yoğun ağ testi için kullanılamaz. Eski `DentAYA_DemoScan_Old.stl` eksik bir üçgende kesiliyor. Özgün dosya korunmuştur.
- Linux yazılım tabanlı WebGL oturumunda 601 ve 602 birlikte açıkken diş formunun kaydı ve yeniden yüklenmesi, elle şekillendirme, geri alma ve yineleme geçti. 47'den 46'ya dönüş sırasında tıklama 30 saniyede tamamlanmadı. Tek sağlam demo dosyasıyla iki ayrı model açılarak uzman akışındaki işlemler tamamlandı. Donanım hızlandırmalı Windows ortamında yoğun çift çeneyle süre ve bellek kontrolü tekrarlanmalıdır.

## CAD ve yüzey bütünlüğü

CAD İş Merkezi, kurum kapsamında vaka aramayı, teslim tarihi ve durum filtrelerini, ok tuşlarıyla seçimi ve açık bir komutla yeni proje başlatmayı destekler. Ctrl+F aramaya, F8 model odaklı görünüme geçer. Altı kamera yönü için doğrudan komutlar vardır. Tasarım ve SCAN kendi başlıklarını kullanır. Kaydet ve çık başarısız olursa çalışma korunur ve yeniden deneme sunulur. Bozuk bir kaydın üstüne boş bir proje yazılmamalıdır. Form düzenlemesi, geri alma, yerel kurtarma ve dışa aktarma sınırları korunur.

- `src/lib/cad-scan-surface.ts` büyük STL verisinde aynı koordinattaki köşeleri indeksler. Yakın ancak farklı noktaları birleştirmez. Mevcut PLY indeksleri, renk ve UV ayrımları korunur. Çizim, kesit ve en yakın yüzey araması bütün üçgenleri kullanır. İndeksli yüzey ve BVH aynı konum ve üçgen dizilerini paylaşır.
- `npm run verify:cad-dense` beş gerçek STL dosyasını ayrı süreçlerde okur. Her üçgen köşesini kaynakla karşılaştırır, BVH yapraklarında her yüzün tek kez bulunduğunu sınar, yüz merkezlerini ve düzlem kesitlerini kontrol eder. 608 için üç yükleme ve temizleme turu vardır. [Ham Linux ölçümleri](verification/RC65/cad-dense-linux.json) Node.js sürecini ölçer. Bunlardan ekran kartı belleği veya Windows performansı çıkarılamaz.

| Tarama | Kaynak ve BVH yüzleri | Tekil köşeler | Kesit parçaları |
| --- | ---: | ---: | ---: |
| 601 | 695.206 | 347.577 | 690 |
| 602 | 669.912 | 334.938 | 704 |
| 605 | 351.517 | 175.657 | 640 |
| 606 | 499.284 | 249.566 | 701 |
| 608 | 905.782 | 452.833 | 1.043 |

608 için konum, normal ve indeks toplamı 21.737.376 bayt. Üç tur sonunda kalan ArrayBuffer miktarı her seferinde 4.352.039 bayt, süreç tepe RSS değeri 410.108 KiB oldu. İlk RC65 tarayıcı testinde WebGL üçgen çağrısı ve analiz yüz sayısı 905.782 olarak ölçüldü. İş Merkezi testinde kayıt hatası, tekrar deneme, klavye, F8 ve kurum engeli sınandı.

Anatomik başlangıç formlarında tüberkül, sırt, omuz ve kesici kenarlar diş grubuna göre düzenlendi. Önceden işlenmiş geometri otomatik olarak yeniden üretilmez. `npm run verify:cad-restoration` 72 ağı, 144 varyantı, 16 ayna çiftini ve 36 yerleştirmeyi sınadı. İç uyum, gerçek kapanış, hasta güvenliği ve imalat onayı bu geometri testlerinin kapsamı dışındadır. Diş Tanımı yalnız `/tooth-setup-preview` adresinde ayrı prototiptir. Onay alınmadan iş akışına bağlanmamalıdır.

### Kuron kabuğu

- Yeni kabuklarda servikal düzlemi kesen üçgenlerin kalan kısmı korunur. İç ve dış yüzeyleri birleştiren üçgenlerin yönleri düzeltildi. Karşılaştırılan yedi formda daha önce 168–176 olan hatalı kenar yönü sayısı sıfıra indi. [53 geometri ve 8.941 kenarın ölçümleri](verification/RC65/cad-shell-linux.json) yön, açık kenar, topoloji, kesim düzlemi ve ölçek testlerini içerir.
- Tasarım ofseti, minimum kalınlık eşiği ve hesaplanan karşılıklı nokta mesafesi farklı değerlerdir. Ofset dünya koordinatlarında milimetre olarak uygulanır. Bu hesap gerçek minimum duvar kalınlığını, kesişmesiz bir iç yüzeyi veya imalat uygunluğunu kanıtlamaz.
- Kayıt sınırlarına uymayan yeni bir kabuk eski önizlemeyi silmez. Önceki projelerde yeni ofset alanı zorunlu değildir. Eski bir kabuk ancak kullanıcı yeniden oluşturduğunda değişir.

## Tarama karşılaştırması ve görüntüleyici

- `src/lib/scan-registration.ts` sabit taramanın bütün üçgenleri üzerinde BVH ile en yakın yüzey noktasını arar. Rijit hizalama için örneklem, son fark haritası için hareketli taramanın tüm köşeleri kullanılır. Görüntüleyici yüz atlamaz. Farklar işaretsiz yüzey uzaklığıdır. Tek yönlü ölçüm, eksik yüzeyleri ve biyolojik değişimi tek başına göstermez.
- Karşılaştırma işi ayrı bir Web Worker içinde yürür. Kapatılan penceredeki sonuç yeni taramaya uygulanmaz. Arşivde karşılaştırma aynı hastanın ve aynı çenenin kayıtları arasında yapılır. Demo ve kurum kayıtları birleştirilmez. Not kaydında yinelenen tıklamalar engellenir. Silme yetkisi ve dönen satır kontrol edilir.
- Perspektif kamera her görünür taramanın dönüştürülmüş bütün köşelerini hesaba katar. Beş tarama yatay, dikey ve iki model yan yana kadrajlarda denendi. [608 karşılaştırması](verification/RC65/scan-comparison-linux.json) aynı ağdaki 452.833 köşede sıfır fark verdi. Bilinen hareketin geri alınmasında RMS yaklaşık 0,00258 mm ölçüldü.
- CAD, tarama ve karşılaştırma yüzeylerinde köşe eksenleri gerçek kamera yönüne bağlıdır. CAD çalışma alanında hareketsiz yüzeyin sürekli yeniden çizilmesi önlenir. Kamera, ışık, fırça, malzeme ve geometri güncellemeleri çizimi yeniler.

## Çalışma alanları

- Klinik gün seçimi randevu takvimine aktarılır. Hasta arama, tarama filtresi, sıralama, kayıt pencerelerinde odak ve tekrar deneme, vaka yetkisi ve seçilen vakaya bağlı finans düzenlendi. Ayrı para birimleri karıştırılmaz.
- Laboratuvarda kabul, tasarım, üretim ve sevk listeleri ile CAD geçişleri ayrıldı. Akademik alanda FDI ve STL filtresi, klavye ve gerçek dosya önizleme var. SCAN, karşılaştırma ve eğitim görünümlerinde hareket yokken sürekli çizim azaltıldı. Önizleme yönü yalnız kamerayı etkiler.
- Lojistikte klavye seçimi ve teslim kanıtının yinelenmesini engelleyen kontroller var. Rol kontrolleri SQL kurallarına göre istemciye yansıtıldı. Veritabanı yetki denetimleri yürürlüktedir.
- Tarayıcıdaki sentetik hesap testinde kayıt, oturum açma, şifre yenileme, pencereye özel ve kalıcı oturum, davet, kurum geçişi ve yanıt vermeyen kimlik hizmeti sırasında kurye çıkışı sınandı. Üretim kimlik hizmetinin erişilebilirliği ayrıca doğrulanmalıdır.

### Liste ve mesaj işlemleri

- Hasta, akademik vaka, tarama, CAD, laboratuvar, dizin ve gönderi listelerinde ok tuşları ile Home ve End kayıt seçer. Satır seçimi diğer komutları çalıştırmaz.
- Laboratuvarlar yayımlanmış dizini okuyabilir. Yalnız klinik yazma yetkisi olan kullanıcılar yeni görüşme başlatır. İlk okuma başarısız olduğunda kayıt oluşturulmaz. Mevcut görüşmenin sahibi ve arşiv durumu korunur. Aynı anda iki istek gelirse benzersiz kayıt tekrar okunur.
- Klinik ve laboratuvar mesajları seçili kurum kimliğine göre sorgulanır. Başka kuruma ait bağlantı farklı bir sohbet açmaz. Akademik alandaki Yorumlar kişisel profildeki yayımlanmış forum gönderilerine gelen yanıtları listeler. Kurye gönderi notları ayrıdır.
- `npm run verify:desktop-actions` JSX içindeki düğmelerin, form işlemlerinin ve sabit hedeflerin yapısal denetimidir. Gerçek hesap, cihaz ve satır düzeyinde erişim testlerinin yerini tutmaz.

## AYA Intelligence

Yerel çıkarım, ayrı bellek görevi, açık kullanıcı talebi ve tıklama gerektiren modül önerileri korunur. Kısmi işlem etiketleri gösterilmez. Klinik kayıt ve CAD değişikliği kendiliğinden yapılmaz. Bellek yaması sadece önceki çalışma belleği ve son kullanıcı iletisiyle değerlendirilir. Deneme modelinin ağırlıkları uygulamaya eklenmedi. Model indirilemezse veya çalışmazsa uygulama hatayı göstermelidir.

Gerçek GGUF ve llama.cpp ile yapılan ara koşularda küçük model bazen kimlik ve serbest anlatımda, 4B deneme modeli ise bellek çıkarımında hata verdi. Yerel çıkarımın çalışması anlamsal kabul için yeterli değildir. `scripts/verify-aya-native.cjs` sonuçları ve `semanticReview.signals` birlikte incelenmelidir.

## Derleme, kanıt ve geri dönüş

1. Kaynak arşivini yeni klasöre çıkarın. Bütünlük denetimi için `node scripts/verify-source-integrity.mjs`, kaynak için `npm run verify` kullanın. CMD dosyasının satır sonları korunmalıdır.
2. Windows üzerinde Node.js 22.12+ ve npm 11+ gerekir. Tek giriş `DENTAYA_GUNCELLE_DERLE.cmd`. Dosyaları yeni bir yerel derleme klasörüne alır. Kurum bağlantısı için çalışma kopyasındaki geçerli `.env.local` dosyası veya dosya seçimi kullanılır. Anahtarları paylaşmayın. Kurulumu açmadan önce mevcut çalışmayı kaydedip uygulamayı kapatın.
3. GitHub Actions dal çıktısı `DentAYA-RC65-Windows-x64`, kurucu `DentAYA-Setup-1.0.0-rc.65.exe`. Kurum anahtarı pakete gömülmez. Geçerli RC64/RC65 tamamlanmış yerel derleme kaydı varsa bağlantı oradan yüklenebilir. İlk kurulumda bağlantı ayarı olmayan bir bilgisayarda hesap hizmeti yapılandırılmalıdır.
4. Windows onayı için aynı Git commit kimliğini belirten `windows-build-receipt.json`, `desktop-smoke-report.json`, `windows-install-smoke.json` ve `SHA256SUMS.txt` dosyalarını denetleyin. Başarılı bir dal derlemesi tek başına imza veya üretim onayı sağlamaz.
5. [RC64 görüntüleri](verification/RC65/before) ve [RC65 görüntüleri](verification/RC65/after) eşleşen örneklerdir. Kurum ve kişi adları sentetiktir. STL verisi [ProsthoObjects3D, Tehran University of Medical Sciences](https://doi.org/10.5281/zenodo.18488594), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Kaynak STL dosyaları değiştirilmemiştir. Görseller farklı kamera ve ışık ayarlarıyla alınmıştır. Anatomi karşılaştırmasında sabit kamera ve ışık kullanılır.
6. Geri dönüş için önce açık projeleri kaydedin, yerel kurtarma kopyaları ile kullanıcı verisini yedekleyin. RC64 kurucusunu ve önceki tamamlanmış derleme klasörünü saklayın. Uygulama verilerini, kullanıcı profilini veya veritabanını silmeyin. RC65 ile işlenen bir tasarımın RC64 içinde açılabilirliğini önce kopyası üzerinde denetleyin.
