'use strict';
const query = new URLSearchParams(window.location.search);
document.documentElement.lang = query.get('locale') || 'tr';
document.querySelector('[role=status]').textContent = query.get('label') || 'Yükleniyor…';
document.querySelector('.version').textContent = query.get('version') || '';
