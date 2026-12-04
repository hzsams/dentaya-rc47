import assert from 'node:assert/strict';
import {ayaSetupError} from '../src/lib/aya-setup-status';
import {recommendAyaProfile} from '../src/lib/aya-model-profile';
assert.match(ayaSetupError('AYA_DISK_FULL','tr'),/disk alanı.*Yer aç/);
assert.match(ayaSetupError('AYA_GGUF_INVALID','tr'),/GGUF v2\/v3/);
assert.match(ayaSetupError('AYA_WINDOWS_REQUIRED','tr'),/Windows.*Ollama/);
assert.match(ayaSetupError('AYA_ENGINE_MISSING','tr'),/motor eksik.*Ollama/);
for(const [code,expected] of Object.entries({AYA_ENGINE_MEMORY:/bellek.*küçük/,AYA_ENGINE_MODEL_LOAD:/yükleyemedi.*GGUF/,AYA_ENGINE_LIBRARY:/gereken dosyalar.*kurulumunu/,AYA_ENGINE_PERMISSION:/izin.*erişim/,AYA_ENGINE_PORT:/bağlantı noktasını.*yeniden/,AYA_ENGINE_START_FAILED:/başlatılamadı.*kurulumunu/})){
 assert.match(ayaSetupError(code,'tr'),expected);assert.equal(ayaSetupError(code,'de'),ayaSetupError(code,'en'));assert.doesNotMatch(ayaSetupError(code,'en'),/AYA_ENGINE_/);
}
assert.match(ayaSetupError('MODEL_MISSING','tr'),/dosyası bulunamadı/);
assert.match(ayaSetupError('LOCAL_BUSY','tr'),/başka bir işlemde/);
for(const error of ['AYA_DOWNLOAD_CHECKSUM','AYA_DOWNLOAD_SIZE','AYA_ENGINE_ARCHIVE'])assert.match(ayaSetupError(error,'tr'),/bütünlüğü doğrulanamadı.*doğrulanmadan kullanılmaz/);
for(const error of ['AYA_DOWNLOAD_FAILED','fetch failed','EAI_AGAIN'])assert.match(ayaSetupError(error,'tr'),/İnternet bağlantısını.*Kurulu yerel modelleri/);
assert.equal(ayaSetupError('AYA_DISK_FULL','de'),ayaSetupError('AYA_DISK_FULL','en'),'Unsupported locales use English without changing the selected language');
assert.match(ayaSetupError('AYA_DISK_FULL','en'),/Free up space/);
const nativeDetail='Could not access C:\\private\\model.gguf at https://secret.invalid';
assert.doesNotMatch(ayaSetupError(nativeDetail,'tr'),/private|secret|https:|C:/,'Raw native error details never become setup instructions');
const GiB=1024**3;
for(const [memoryBytes,cpuThreads,name,maxTokens] of [
 [8*GiB,4,'Lite',512],[16*GiB,2,'Lite',512],[14*GiB-1,8,'Lite',512],
 [14*GiB,4,'Standard',1024],[16*GiB,8,'Standard',1024],[32*GiB,7,'Standard',1024],
 [28*GiB,8,'Advanced',1536],[32*GiB,12,'Advanced',1536],
] as const)assert.deepEqual(recommendAyaProfile({memoryBytes,cpuThreads}),{name,maxTokens});
for(const hardware of [undefined,{memoryBytes:0,cpuThreads:4},{memoryBytes:NaN,cpuThreads:4},{memoryBytes:16*GiB,cpuThreads:0},{memoryBytes:16*GiB,cpuThreads:2.5}])assert.equal(recommendAyaProfile(hardware),null);
console.log('PASS: actionable disk/GGUF/platform/integrity/network/engine/startup/busy/missing-model guidance, English fallback and private native-detail exclusion.');
