const messages = {
    COURIER_PROFILE_MANAGER_REQUIRED: [
        'Sürücü profillerini yalnız lojistik yöneticisi bağlayabilir.',
        'Only a logistics manager can link driver profiles.',
    ],
    COURIER_PROFILE_ACTIVE_MEMBER_REQUIRED: [
        'Hesap bu lojistik kurumunda etkin bir kurye üyesi olmalı.',
        'The account must be an active courier member of this organization.',
    ],
    COURIER_PROFILE_INVALID_DETAILS: [
        'Sürücü adını, araç türünü ve plakayı kontrol edin.',
        'Check the driver’s name, vehicle type and registration plate.',
    ],
    COURIER_PROFILE_ALREADY_LINKED: [
        'Bu kurye hesabına bir sürücü profili zaten bağlı.',
        'This courier account already has a linked driver profile.',
    ],
    COURIER_PROFILE_UNAVAILABLE: [
        'Sürücü profili değişmiş olabilir. Profilleri yeniden yükleyin.',
        'The driver profile may have changed. Reload the driver profiles.',
    ],
    PGRST202: [
        'Kurye hesabı bağlama hizmeti bu veritabanında henüz kullanılamıyor.',
        'Courier account linking is unavailable on this database.',
    ],
    fallback: [
        'Sürücü profilleri işlenemedi. Bağlantıyı kontrol edip yeniden deneyin.',
        'Driver profiles could not be processed. Check the connection and try again.',
    ],
} as const;

export function courierDriverProfileError(error: unknown, locale: string) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    const message = error && typeof error === 'object' && 'message' in error ? error.message : undefined;
    const key = code === 'PGRST202' ? code : typeof message === 'string' && Object.hasOwn(messages, message) ? message as keyof typeof messages : 'fallback';
    return messages[key][locale === 'tr' ? 0 : 1];
}
