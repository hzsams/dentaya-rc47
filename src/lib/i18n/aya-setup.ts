// Setup copy uses explicit TR/EN fallback without changing the selected language.
export function ayaSetupText(locale:string){
 const tr=locale==='tr';
 return {title:'Ollama · Qwen3 4B',hint:tr?'Ollama bu bilgisayarda kurulu ve açık olmalıdır. qwen3:4b etiketi değişebilir. İndirdikten sonra modeli seçip yanıtını inceleyin.':'Ollama must be installed and running on this computer. The qwen3:4b tag can change. After downloading, select the model and review its replies.',download:tr?'Ollama ile 4B modeli indir':'Download 4B model with Ollama',cancel:tr?'4B indirmeyi durdur':'Stop 4B download',getOllama:tr?'Ollama’yı indir':'Download Ollama',offline:tr?'Ollama bağlantısı yok. Ollama’yı kurup açtıktan sonra modelleri yenileyin.':'Ollama is unavailable. Install and start Ollama, then refresh models.'};
}
export function ayaInspectorText(locale:string){
 const tr=locale==='tr';
 return {
  title:tr?'AYA Model Merkezi':'AYA Model Center',privacy:tr?'API anahtarı veya DentAYA hesabı gerekmez. Sohbet bu bilgisayarda çalışır; buluta otomatik geçiş yoktur.':'No API key or DentAYA account is required. Chat runs on this computer with no automatic cloud fallback.',
  engine:tr?'1 · Çalıştırıcı':'1 · Runtime',model:tr?'2 · Model dosyası':'2 · Model file',ready:tr?'3 · Yanıtı kontrol et':'3 · Check the reply',installed:tr?'Kurulu':'Installed',missing:tr?'Kurulum gerekli':'Setup required',ollamaOnline:tr?'Ollama bağlantısı açık':'Ollama is available',choose:tr?'Kurulu modeli seçin':'Select an installed model',selected:tr?'Seçili model listede':'Selected model is listed',replyHint:tr?'Dosyanın bulunması yanıt kalitesini doğrulamaz. Seçili modelle ayrı kabul oturumunu çalıştırıp yanıtları inceleyin.':'A listed model file does not establish reply quality. Run the separate acceptance session with the selected model and review its replies.',
  managed:tr?'Yerleşik motor':'Managed runtime',alternative:tr?'Diğer model seçenekleri':'Other model options',progress:tr?'Kurulum ilerlemesi':'Setup progress',ollamaProgress:tr?'Ollama indirme ilerlemesi':'Ollama download progress',unknownTotal:tr?'toplam boyut bekleniyor':'waiting for total size',engineDownload:tr?'Yerel motor indiriliyor ve dosya bütünlüğü doğrulanıyor…':'Downloading the local runtime and verifying file integrity…',checking:tr?'Dosya bütünlüğü doğrulanıyor':'Verifying file integrity',idle:tr?'Kurulum işlemi yok':'No setup operation',quality:tr?'Hazır olma, modelin yüklenebilmesini ifade eder. Yanıtlar kullanıcı incelemesi gerektirir.':'Readiness means the model can be loaded. Replies require user review.',
 };
}

export function ayaModelCenterText(locale:string){
 const tr=locale==='tr';
 return {
  hardware:tr?'Donanım önerisi':'Hardware recommendation',unknownHardware:tr?'Donanım bilgisi alınamadı.':'Hardware details are unavailable.',threads:tr?'işlemci iş parçacığı':'CPU threads',
  ramUnit:'GiB RAM',tokenUnit:tr?'token':'tokens',hashAlgorithm:'SHA-256',
  maxTokens:tr?'önerilen yanıt üst sınırı':'suggested reply limit',applyLimit:tr?'Bu yanıt sınırını uygula':'Apply this reply limit',activeLimit:tr?'Önerilen yanıt sınırı etkin.':'Suggested reply limit is active.',saveError:tr?'AYA yanıt sınırı bu cihaza kaydedilemedi.':'The AYA reply limit could not be saved on this device.',
  loaded:tr?'Motorda yüklü':'Loaded in runtime',fileAvailable:tr?'Model dosyası bulundu':'Model file found',fileMissing:tr?'Model dosyası bekleniyor':'Model file needed',
  windowsInstall:tr?'Yerleşik motorun otomatik kurulumu Windows içindir.':'Automatic managed runtime setup is available on Windows.',
  catalog:tr?'Model kataloğu':'Model catalog',managed:tr?'Yerleşik seçenek':'Managed option',experimental:tr?'Deneysel · kabul testini geçemedi':'Experimental · acceptance test failed',
  source:tr?'Sabit kaynak sürümü':'Pinned source revision',license:tr?'Lisans':'License',publisher:tr?'Yayımlayan':'Publisher',
  desktopOnly:tr?'Yerel modeller DentAYA masaüstü uygulamasından yönetilir.':'Manage local models from the DentAYA desktop app.',
  saveModelError:tr?'Model tercihi bu cihaza kaydedilemedi.':'The model preference could not be saved on this device.',
 };
}
