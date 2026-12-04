const en = {
  login: 'Sign in', register: 'Create account', request: 'Reset your password', recovery: 'Set a new password',
  email: 'Email', name: 'Full name', password: 'Password', newPassword: 'New password', confirm: 'Confirm password',
  show: 'Show password', hide: 'Hide password', remember: 'Remember me', forgot: 'Forgot password?',
  sendRecovery: 'Send reset link', savePassword: 'Save password', back: 'Back to sign in',
  newAccount: 'New to DentAYA?', hasAccount: 'Already have an account?', demo: 'Open demo',
  connecting: 'Please wait…', serviceUnavailable: 'Account access is unavailable. Check the server connection.',
  invalidCredentials: 'Check your email and password.', confirmEmail: 'Confirm your email before signing in.',
  accountCreated: 'Check your inbox to confirm your account.',
  resetSent: 'If the address is registered, a password reset link will arrive by email.',
  invalidRecovery: 'This reset link is missing or has expired. Request a new link from the sign-in page.',
  passwordSaved: 'Password updated. Sign in with your new password.',
  passwordMismatch: 'Passwords must match.', invalidName: 'Enter your full name.',
  weakPassword: 'Choose a stronger password.', retry: 'The request could not be completed. Try again.',
  tooManyAttempts: 'Too many attempts. Wait a moment and try again.',
};

const tr: typeof en = {
  login: 'Giriş yap', register: 'Hesap oluştur', request: 'Şifreni sıfırla', recovery: 'Yeni şifre belirle',
  email: 'E-posta', name: 'Ad soyad', password: 'Şifre', newPassword: 'Yeni şifre', confirm: 'Şifreyi doğrula',
  show: 'Şifreyi göster', hide: 'Şifreyi gizle', remember: 'Beni hatırla', forgot: 'Şifremi unuttum',
  sendRecovery: 'Bağlantı gönder', savePassword: 'Şifreyi kaydet', back: 'Girişe dön',
  newAccount: 'DentAYA’da yeni misin?', hasAccount: 'Zaten hesabın var mı?', demo: 'Demoyu aç',
  connecting: 'İşleniyor…', serviceUnavailable: 'Hesap erişimi kullanılamıyor. Sunucu bağlantısını kontrol et.',
  invalidCredentials: 'E-posta ve şifreni kontrol et.', confirmEmail: 'Giriş yapmadan önce e-postanı doğrula.',
  accountCreated: 'Hesabını doğrulamak için gelen kutunu kontrol et.',
  resetSent: 'Adres kayıtlıysa şifre sıfırlama bağlantısı e-postayla gönderilir.',
  invalidRecovery: 'Bağlantının süresi dolmuş veya bağlantı eksik. Giriş ekranından yeni bağlantı iste.',
  passwordSaved: 'Şifren güncellendi. Yeni şifrenle giriş yap.',
  passwordMismatch: 'Şifreler aynı olmalı.', invalidName: 'Adını ve soyadını gir.',
  weakPassword: 'Daha güçlü bir şifre seç.', retry: 'İşlem tamamlanamadı. Tekrar dene.',
  tooManyAttempts: 'Çok fazla deneme yapıldı. Biraz bekleyip tekrar dene.',
};

export function authText(locale: string) { return locale === 'tr' ? tr : en; }
