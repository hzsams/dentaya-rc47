# Vaka listelerinde 3B diş görünümü

Bu kaydı sonlandıran dal `codex/vaka-dis-semasi`. Başlangıç noktası teslim edilmiş RC65 kaynak kodu `6df874914f60ea9286c9654a9cf183d65f7306c9`. Paket sürümü korunuyor. RC65 kurucusu bu eklemeleri içermez.

## Değişiklik

- Hasta kaydında aynı kullanıcı, klinik, hasta ve demo kapsamındaki vakalardan biri seçiliyor. Son güncellenen vaka ilk sırada. Farklı vakaların dişleri birleştirilmiyor. Hasta değişince önceki istek iptal ediliyor.
- Hasta, vaka, laboratuvar, CAD İş Merkezi ve akademik listelerinde kayıtlı FDI numaraları korunuyor. `FdiArchPreview` yeni vaka formunun `ToothAnatomyView` bileşenini üstten, salt okunur görünümde kullanıyor. Liste görünümü seçili dişleri mavi gösteriyor. Köprü ve rol bilgisi çıkarımı yapmıyor.
- Model 28 anatomik dosya ve bunlardan türetilmiş dört temsili yirmilik diş kullanıyor. Süt dişleri yalnız numarayla gösteriliyor. Bu, hastanın gerçek taraması veya tanısal değerlendirme değildir.
- CAD komut düğmelerinin 31 piksel alt sınırı diş etiketi düğmelerine uygulanmıyor. Diş Tanımı prototipi ayrı. Veritabanı şeması ve kayıt işlemleri değiştirilmedi.

## Devam kaydı

Önce `git status -sb`, `git rev-parse HEAD` ve `node scripts/verify-source-integrity.mjs` ile kaynağı doğrulayın. Next geliştirme sunucusu çalışırken `next-env.d.ts` geçici olarak dev dizinine işaret edebilir. Dev sunucusu durdurulduktan sonra yalnız otomatik üretilen farkı kontrol edin.

Yerel doğrulamalar için `npm run typecheck`, `npm run verify:system-translations`, `npm run verify:tooth-layout`, `npm run verify:tooth-appearance` ve değişen TSX dosyalarının ESLint kontrolü kullanıldı. Tarayıcıda sentetik hesap ve vaka yanıtları kullanıldı. Kullanıcı verisine yazılmadı. Gerçek hesap, klinik kabul ve yeni Windows kurulumu denenmedi.

RC66 Master Prompt bu kayıt sırasında erişilebilir değildi. Numaralı aşamalardan hiçbiri tamamlanmış sayılmadı. Dosya geldiğinde tam metni, dosya özetini ve her aşamanın kabul koşullarını kaydedip aşama 0 ile başlayın. Bu dalın değişikliklerini ve son teslim RC65 dalını koruyun.
