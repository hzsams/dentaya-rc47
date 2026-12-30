# DentAYA RC66 çalışma kaydı

Kullanıcının doğrudan ilettiği 0–12 sırası geçerlidir. Ana dal ve kurulu ürün değiştirilmez. Başlangıç `12b4f36f90c195e54424da493b06f1395b22400a` = RC65 `6df8749` + vaka oluşturmadaki 3B anatomik görünümler. Geliştirme dalı `codex/rc66-desktop`. Diş Tanımı önizlemesi bağımsız kalır.

## Tekrar başlatma
`git status -sb`, `git log -5 --oneline` ve aşağıdaki son kaydı kontrol et. Çalışma kopyasındaki yeni işleri koru. Önceki aşamada kalan hatayı doğrula. Her aşamada uygulamayı çalıştır, ilgili testi tekrar et ve kaydet. Başlangıç verileri /workspace/evidence/rc66-input ve /workspace/evidence/rc66-scenes/before. Yenileri ayrı dizine yaz. Yerel sunucu 127.0.0.1:3078, sadece yalıtılmış örnek veriler 127.0.0.1:54321. Gerçek hesap, Windows ve klinik doğrulamasını ayrı raporla.

## Aşamalar
0 mimari ve temel ölçümler → 1 masaüstü kabuğu → 2 yüzey ve tipografi → 3 araç panelleri → 4 kamera → 5 ışık ve materyal → 6 CAD → 7 geometri → 8 SCAN → 9 aktarım → 10 yerel AYA → 11 performans ve kurtarma → 12 son kabul ve karşılaştırma.

### 0 · Başlangıç
- Electron ana süreç ve izinli IPC, Next.js/React çalışma alanı, WorkspaceChrome ve tema değişkenleri. CAD ve SCAN tam ekran bağımsız modüller. Three.js WebGL2 kullanılıyor. DesignStudioClient proje ve kayıt durumunu, DesignViewport sahne ile fırçayı yönetiyor. SCAN dosya bazında kalite ve milimetre onayı tutuyor. Yerel AYA CAD araçları kapsam ve anlık durum doğrulamasıyla çalışıyor.
- RC65 ve vaka dalı uzak uçları doğrulandı. 3166 kaynak dosyası başlangıç denetiminden geçti. Aynı commit için 57 önceki tarayıcı kontrolü ve 25 PNG korundu. Yeni koşuda Hastalar, beş seçili diş, gezinme panelini daraltma ve açma doğrulandı (Chromium, örnek hesap).
- Riskler: etkisiz fırça darbesinde geçmiş kaybı, farklı vakadan tarama seçimi ve kodlama/açma bütçesi farkı. Üretim veritabanı kullanılmıyor.

### 1 · Masaüstü kabuğu
Sürüm 1.0.0-rc.66. Tek CMD, sürüm denetimi, RC64/65 ayarlarını da tanıyan Electron okuması. Gezinme ve durum şeridi, yoğunluk ve F6/Shift+F6 odak döngüsü. verify-release ve uygulamada Hasta paneli, daraltma, oklar, Home, F6/Shift+F6 geçti. 0. aşamada iki çözünürlükte ek CAD (695206) ve SCAN (905782) dosyası açıldı. İlk fikstürdeki sıfır yazma varsayımı CAD otomatik kaydı yüzünden başarısız oldu. İstek yerel ortamda yakalandı.

### 2 · Yüzeyler ve kontrollere basma geri bildirimi
Temaya bağlı katman, odak, basılı komut ve iç gölge. Uygulamada 1366×768 gerçek fare basımı gölge değişikliği ve klavye geçişleri geçti. Ayrı CAD tekrarında doğru id, aktör, revizyon, diş, kaynak ve açılmış kayıt içeriğiyle yalnız tek otomatik PATCH doğrulandı. İlk görseller değişmedi.

### 3 · Boyutlandırılabilir CAD araç paneli
Dışa sürüklenen panelde ve sabit durumdayken klavye, fare, cihazda genişlik, varsayılana dönüş. verify-cad-panel ve sahne testi geçti. 601.stl üzerinde Shift+Sağ, ayırma, sürükleyerek genişletme, katlama, yeniden sabitleme ve genişlik sıfırlama denendi.

### 4 · İmleç odaklı kamera ve yüzey pivotu
CAD yakınlaştırması işaretçi ışınında, dönüş başlangıcı görünür kesit/yüzeyde. SCAN için çift tıkla pivot, odaklı tekerlek ve yumuşak geçişler. 36/36 CAD etkileşimi, CAD izdüşümü ve 144 SCAN denetimi geçti. SCAN 905782/905782. CAD ilk koşuda geçti. Eşzamanlı tip denetimi sırasında tekrar ekran alımı zaman aşımına uğradı. Hareket kapalıyken sönümleme ve panelin effect dönüş tipi düzeltildi. Aynı 695206 yüzlü taramada tekrar yakınlaştırma ve sağ sürükleme geçti.

### 5 · Derinlik, temas gölgeleri ve dental yüzey
Doğal ve seramik opak sahnelerde çok örneklemeli renk/derinlik geçişi, ekran uzayında çevresel örtülme ve yumuşak kısa temas gölgesi. 3 milyon piksel üzerinde, düşük bellek, teknik ve saydam görünümlerde doğrudan PBR/ACES yolu. Restorasyon malzemesi ve katman denetimleri geçti. Gerçek CAD 1366×768 studio-depth etkin, WebGL2, 695206 üçgenlik kaynak, görsel incelendi. Bu ekran uzayı etkisi fiziksel temas ölçümü değildir.

### 6 · CAD adım şeridi ve bağlam menüsü
Mevcut geçiş kurallarıyla sekiz kılavuzlu adım, aktif görev, daha geniş sahne ve klavyeli sağ tık. CAD panel ve guided denetimleri geçti. İlk sekme konum testinde taşma görüldü. Menü boyutu sekme değiştiği anda ölçüldü. Tekrarda 1366×768, 947→970 px sahne genişliği, kilitli adımlar, Görünüm sekmesi, sınırlar ve Escape geçti.

### 7 · Mesh, fırça geçmişi ve katı çalışma çıktısı
96 kapalı mesh, 768 darbe, 0 dejenere yüz. Etkisiz darbeler geçmişi silmez. Eğik kole merkezleme, hatalı eksen ve kontur kapıları, yoğun preparasyon örneklemesi. 144 günlük CAD, 36 kole, 12 preparasyon örneği geçti. İmplant dayanaklı kuron denendi, cerrahi planlama yapılmadı. Manifold 3.2.1 dağıtımı npm kilidi ve Apache lisansıyla yerel. Ayrı çalışma STL'si için dönüşümlü 2 katı + bağlantı birleşimi 2256 yüz, açık ve kopuk örnek reddi geçti. Chromium işçisinde tek birleşik kutu 20 yüz. Gerçek klinik köprü teslimi sınanmadı. Günlük CAD tarayıcı testinin 121 kontrol satırı korunarak çalışan yerel sunucuda denendi, rapor pass=true. Kayıt, yeniden açma, geçmiş, kurtarma kilidi, vaka geçişi ve simüle AYA onayı dahil.

### 7b · Birden çok ünitede bağlantı ucu
Bağlantı seçiminde görünür komşu üniteler, kesit, değişen kaynak ve geçersiz ilk uç kontrol edilir. Panel, etkileşim 36/36, katı birleştirme, kamera ve katman testleri tekrar geçti.

### 8 · Tarama stüdyosu
Bağımsız üst, alt ve kapanış simgeleri, dosya adı, onay/yükleme durumu, kompakt başlık ve araçlar. Gerçek SCAN ekranı, 905782 yüz, beş boyut (1366–3840) ve %125 ölçek geçti. Ayrı STL/PLY taslakları, birim doğrulama, uymayan dosyanın reddi ve tek açık kayıt işlemi yalıtılmış arka uçta geçti.

### 9 · SCAN ve CAD arasında vaka ve revizyon aktarımı
Kayıt numaraları URL ile taşınıyor. CAD yalnız yetkili sorguda aynı vaka, hasta, kurum, mm onayı ve kayıt zamanıyla eşleşen grubu bağlıyor. Kaynak koordinatları korunuyor, kayıtlı proje kaynağı ve açık çene seçimleri öncelikli. Kapanış ana model olamaz, otomatik hizalama varsayılmaz. Hasta/vaka değişiminde mm onayı ve önceki transfer temizlenir. Birim denetimi ve çalışan CAD'de üst, alt ve kapanış referanslarını otomatik kayıt yükünde doğrulayan test geçti.

### 10 · Yerel AYA ve onaylı tarama araçları
CAD bağlamında bağlı kapanış ile doğrulanmış hizalama ayrıldı. SCAN seçili aşama, ağ, mm ve kayıt durumunu mevcut yerel modele taşır. Dosya ve hasta bilgileri otomatik bağlama girmez. Araçlar yalnız izinli yerel kümeye ve açık tıklamaya bağlı. İlk uygulama açılışında hatalı UserText importu giderildi. Tarayıcı simüle IPC ile 7/7 (onay, tel kafes, geç gelen yanıt, yazma ve gizlilik). Mevcut AYA agent, cad-agent, work ile 141 oturum bellek örneği ve yeni eylem kontrolleri geçti. Qwen3 1.7B yerel çıkarımının ilk koşusunda üst çene ve onaysız mm doğru tanındı.

### 10b · Kayıt ve birim doğrulamasını ayır
İlk Qwen3 1.7B Q8_0 yerel SCAN denemesinde 1/2 ham yanıt doğruydu. Alt çenede model birim onayını kayıt başarısı sandı, filtre yanıtı engelledi. Kayıt soruları artık model çağırmadan uygulama durumundan yanıtlanıyor. Güncel bağlamla aynı iki ham yerel çıkarım 2/2 geçti. Tarayıcıda simüle IPC testi ek durum sorusuyla 8/8 geçti. Bu sonuç 4B veya klinik kabulü kapsamaz.

### 11 · Kayıt bütünlüğü, kurtarma ve GPU ömrü
CAD görünürlüğü değişirken bekleyen düzenlemeleri yerel kayda başlatır. Zaman ve işlem sırası korunur. 50 paralel IndexedDB taklidi yazımda son kopya korundu, 46 eski istek reddedildi. v1 açık ve sıkıştırılmış kayıtlarla tam 24.000.000 bayt yeniden açıldı. 12 bayt fazlası hem kayıtta hem okumada reddedildi. Görsel tampon yakalanmadan önce sahne çizilir, işaret ve ölçüm kaynakları temizlenir. Uygulamada 601.stl ile yeniden 695206 yüz, otomatik kayıt içeriği, WebGL2 ve taşma testi geçti. RC66 test komutunda katı birleştirme için eksik tsx yükleyicisi eklendi. npm run verify:rc66 dokuz test dosyası, performans 8/8, sürüm etiketi ve ortam geçişi geçti.

### 12a · Tarama dosyalarını seçili hastayla sınırla
İncelemede eski dosyanın farklı bir hastaya yeniden onaylanabilmesi riski bulundu. Hasta/vaka seçiminde vazgeçmek taslağı korur. Açık onayla geçiş eski dosya ve kişiye özgü notları temizler. Hasta ve vaka uyuşmazlığı kaydı engeller. Önceki sekiz SCAN ve AYA kontrolüne iki hasta geçişi eklendi. 10/10 geçti, sunucu yazımı yok. Modelin gerçek dışı başarı ifadeleri için ek TR/EN testleri geçti. Her iki 3B ekranın 1366 ve 1920 görüntüleri, ayrıca beş panelde 57 kontrol ve 25 görüntü alındı. Bu görüntüler d1daa57 sürümünden. Sonrasında SCAN kayıt ve AYA denetimleri güçlendirildi. Yeni geniş ekran koşusuna geçmeden geçici geliştirme önbelleği temizlendi.

### 12b · Sürüm, çeviri ve küçük ekran kabul düzeltmeleri
Windows paketleme mantığı 55/55, örnek hesap kurtarma 3/3 ve sunucu/taşıma 8/8. RC64/65 ayarları korunur. Desteklenmeyen örnek RC67, geçerli RC66 ve eksik/yanlış RC66 fişleri ayrıca denetlenir. 2059 görünür metin, 4894 anahtar ve 45 paketin yapısı doğrulandı. RC65 yerel düzeltmeleri yalnız kayıtlı önceki katalog özetinden okunur. Yeni metinler ana dil editörü incelemesinden geçmedi. Mevcut 1008 soruluk katalog RC66 için dışa aktarıldı. 1366×768 CAD İş Merkezi alt kesicilerinde durum çubuğu örtüşmesi görüldü. Kısa ekran yerleşimi düzeltildi. Derleme ve çalışma zamanı doğrulaması aşağıda izlenecek.
