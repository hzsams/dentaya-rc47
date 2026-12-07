const tr = {
    choose: 'Çalışma alanı seç', switch: 'Çalışma alanını değiştir', loading: 'Çalışma alanı hazırlanıyor…',
    unavailable: 'Kurum üyeliği doğrulanamadı.', retry: 'Yeniden dene', denied: 'Bu çalışma alanında bu araç kullanılamıyor.',
    localAya: 'Yerel AYA', returnHome: 'Ana Sayfaya dön', logOut: 'Oturumu kapat',
    signingOut: 'Oturum kapatılıyor…', signOutError: 'Bu cihazdaki oturum kaydı silinemedi.',
    create: 'Kurum oluştur', join: 'Davet koduyla katıl', orgName: 'Kurum adı',
    clinic: 'Klinik', laboratory: 'Laboratuvar', academic: 'Akademik', courier: 'Kurye ve Lojistik',
    academicTitle: 'Akademik Ana Sayfa', education: 'Eğitim vakaları', references: 'Eğitim kaynakları', community: 'Mesleki topluluk',
    demo: 'Demo çalışma alanı', workManager: 'İş Yöneticisi', navigation: 'Çalışma alanı modülleri',
    home: 'Ana Sayfa', localStart: 'Yerel araçlar', moduleSearch: 'Modül ara', navToggle: 'Gezinme bölmesini daralt',
    clinicDescription: 'Hasta, randevu ve vaka akışı',
    laboratoryDescription: 'Tasarım ve üretim iş akışı',
    academicDescription: 'Eğitim ve mesleki araştırma',
    courierDescription: 'Alım, taşıma ve teslimat',
    logisticsAya: 'AYA Logistics', draftError: 'Kurum oluşturulamadı.',
    trainingScanInfo: 'Araştırma taramaları yalnızca eğitim içindir. Dosyalarda restorasyon tasarımı veya üretici bileşeni yoktur.',
};
const en: typeof tr = {
    choose: 'Choose a workspace', switch: 'Switch workspace', loading: 'Preparing workspace…',
    unavailable: 'Workspace membership could not be verified.', retry: 'Retry', denied: 'This tool is unavailable in the active workspace.',
    localAya: 'Local AYA', returnHome: 'Back to Home', logOut: 'Sign out',
    signingOut: 'Signing out…', signOutError: 'The session stored on this device could not be cleared.',
    create: 'Create an organization', join: 'Join with an invitation code', orgName: 'Organization name',
    clinic: 'Clinic', laboratory: 'Laboratory', academic: 'Academic', courier: 'Courier and Logistics',
    academicTitle: 'Academic Home', education: 'Training cases', references: 'Learning resources', community: 'Professional community',
    demo: 'Demo workspace', workManager: 'Work Manager', navigation: 'Workspace modules',
    home: 'Home', localStart: 'Local tools', moduleSearch: 'Find a module', navToggle: 'Collapse the navigation pane',
    clinicDescription: 'Patients, appointments and cases',
    laboratoryDescription: 'Design and production workflow',
    academicDescription: 'Training and professional research',
    courierDescription: 'Pickup, transport and delivery',
    logisticsAya: 'AYA Logistics', draftError: 'The organization could not be created.',
    trainingScanInfo: 'Research scans are for training. The files contain no restoration design or manufacturer components.',
};
export function workspaceText(locale: string) {
    return locale === 'tr' ? tr : en;
}
