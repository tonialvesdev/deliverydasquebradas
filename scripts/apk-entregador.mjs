/**
 * Gera o .apk do app do entregador (Android): app próprio (Capacitor, em app-entregador/) que abre /entregador num
 * WebView dele, sem depender de navegador. O conteúdo é o do site, então as mudanças do app chegam sozinhas; o .apk
 * só precisa de versão nova quando mudar o lado Android (nome, ícone, permissões).
 *
 *   npm run apk:entregador -- [versao]           (ex.: 1.0.1; o código de versão sobe sozinho)
 *
 * Precisa do Android SDK (ANDROID_HOME, padrão "D:\Android Studio") e do JDK do Android Studio. A chave de assinatura
 * fica FORA do repositório (DDQ_CHAVES, padrão "D:\DeliveryDasQuebradas-chaves"): sem ela não sai versão nova que
 * instale por cima da antiga. Na primeira vez a chave é criada e a senha guardada ao lado dela. Na mesma pasta,
 * entregador-google-services.json (do Firebase) liga a notificação com o app fechado.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SDK = process.env.ANDROID_HOME || 'D:\\Android Studio';
const JDK = process.env.DDQ_JDK || 'C:\\Program Files\\Android\\Android Studio\\jbr';
const CHAVES = process.env.DDQ_CHAVES || 'D:\\DeliveryDasQuebradas-chaves';
const APP = join(process.cwd(), 'app-entregador');
const ANDROID = join(APP, 'android');
const SAIDA = join(process.cwd(), 'release-apk');

const keystore = join(CHAVES, 'entregador.jks');
const arquivoSenha = join(CHAVES, 'entregador-senha.txt');
const arquivoVersao = join(CHAVES, 'entregador-versao.txt');
const keytool = join(JDK, 'bin', 'keytool.exe');
const ambiente = { ...process.env, JAVA_HOME: JDK, ANDROID_HOME: SDK };

mkdirSync(CHAVES, { recursive: true });
if (!existsSync(keystore)) {
  const senha = randomBytes(18).toString('base64url');
  execFileSync(keytool, [
    '-genkeypair',
    '-keystore',
    keystore,
    '-alias',
    'entregador',
    '-keyalg',
    'RSA',
    '-keysize',
    '2048',
    '-validity',
    '10000',
    '-storepass',
    senha,
    '-keypass',
    senha,
    '-dname',
    'CN=Delivery das Quebradas, O=Delivery das Quebradas, C=BR'
  ]);
  writeFileSync(arquivoSenha, senha);
  console.log(`Chave nova criada em ${keystore}. Guarde uma cópia desta pasta!`);
}
const senha = readFileSync(arquivoSenha, 'utf8').trim();
const codigo = (existsSync(arquivoVersao) ? Number(readFileSync(arquivoVersao, 'utf8')) : 0) + 1;
// Argumentos: a versão (ex.: 1.0.3) e, se quiser, --obrigatoria (o app fica bloqueado até atualizar).
const argumentos = process.argv.slice(2);
const obrigatoria = argumentos.includes('--obrigatoria');
const versao = argumentos.find((item) => !item.startsWith('--')) || `1.0.${codigo - 1}`;

// Firebase (notificação com o app fechado): o arquivo do projeto fica junto da chave, fora do repositório.
const googleServices = join(CHAVES, 'entregador-google-services.json');
const googleServicesNoApp = join(ANDROID, 'app', 'google-services.json');
if (existsSync(googleServices)) copyFileSync(googleServices, googleServicesNoApp);
else {
  rmSync(googleServicesNoApp, { force: true });
  console.warn(`
Sem ${googleServices}: este .apk NÃO recebe notificação com o app fechado.
`);
}

if (!existsSync(join(APP, 'node_modules'))) execFileSync('npm', ['ci'], { cwd: APP, stdio: 'inherit', shell: true });
// As telas vão dentro do .apk: compila e monta app-entregador/www (o mesmo pacote que os apps instalados baixam).
execFileSync('node', [join('scripts', 'telas-app.mjs'), 'entregador'], { stdio: 'inherit' });
execFileSync('npx', ['cap', 'sync', 'android'], { cwd: APP, stdio: 'inherit', shell: true });

const gradleApp = join(ANDROID, 'app', 'build.gradle');
writeFileSync(
  gradleApp,
  readFileSync(gradleApp, 'utf8')
    .replace(/versionCode \d+/, `versionCode ${codigo}`)
    .replace(/versionName "[^"]*"/, `versionName "${versao}"`)
);

// Erro do Gradle sai sem a linha de comando (ela tem a senha da chave).
try {
  execFileSync(
    join(ANDROID, 'gradlew.bat'),
    [
      'assembleRelease',
      `-Pandroid.injected.signing.store.file=${keystore}`,
      `-Pandroid.injected.signing.store.password=${senha}`,
      '-Pandroid.injected.signing.key.alias=entregador',
      `-Pandroid.injected.signing.key.password=${senha}`
    ],
    { cwd: ANDROID, env: ambiente, stdio: 'inherit', shell: true }
  );
} catch {
  console.error('\nO Gradle falhou (veja o erro acima).');
  process.exit(1);
}

mkdirSync(SAIDA, { recursive: true });
const final = join(SAIDA, 'entregador-ddq.apk');
copyFileSync(join(ANDROID, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'), final);
copyFileSync(final, join(SAIDA, `entregador-ddq-${versao}.apk`));
writeFileSync(arquivoVersao, String(codigo));

// Arquivo da versão (publicado em /downloads/entregador/versao.json junto do .apk): o app compara com a versão instalada
// e mostra "Tem uma versão nova". "minimo" é o código mais antigo que ainda pode ser usado: abaixo dele, o app
// bloqueia até atualizar. Sem --obrigatoria, o mínimo continua o da última atualização obrigatória.
const arquivoJson = join(SAIDA, 'entregador-versao.json');
let minimo = 0;
try {
  minimo = Number(JSON.parse(readFileSync(arquivoJson, 'utf8')).minimo) || 0;
} catch {
  /* primeira vez */
}
if (obrigatoria) minimo = codigo;
writeFileSync(
  arquivoJson,
  JSON.stringify({ versao, codigo, minimo, publicadoEm: new Date().toISOString() }, null, 2) + '\n'
);
console.log(`\nPronto: ${final} (versão ${versao}, código ${codigo}${obrigatoria ? ', obrigatória' : ''})`);
console.log(`Arquivo da versão: ${arquivoJson} (publique junto, em /downloads/entregador/versao.json)`);
