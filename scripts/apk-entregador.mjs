/**
 * Gera o .apk do app do entregador (Android): uma "casca" TWA que abre /entregador em tela cheia. O app continua sendo
 * o site, então as atualizações do app chegam sozinhas; o .apk só precisa de versão nova quando mudar nome ou ícone.
 *
 *   npm run apk:entregador -- [versao]           (ex.: 1.0.0; o código de versão sobe sozinho)
 *
 * Precisa do Android SDK (ANDROID_HOME, padrão "D:\Android Studio") e do JDK do Android Studio. A chave de assinatura
 * fica FORA do repositório (DDQ_CHAVES, padrão "D:\DeliveryDasQuebradas-chaves"): sem ela não sai versão nova que
 * instale por cima da antiga. Na primeira vez a chave é criada e a senha guardada ao lado dela.
 */
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { AndroidSdkTools, Config, ConsoleLog, JdkHelper, TwaGenerator, TwaManifest } from '@bubblewrap/core';

const HOST = 'deliverydasquebradas.maispedidoai.tech';
const PACOTE = 'br.com.deliverydasquebradas.entregador';
const SDK = process.env.ANDROID_HOME || 'D:\\Android Studio';
const JDK = process.env.DDQ_JDK || 'C:\\Program Files\\Android\\Android Studio\\jbr';
const CHAVES = process.env.DDQ_CHAVES || 'D:\\DeliveryDasQuebradas-chaves';
const PROJETO = join(process.cwd(), 'android-entregador');
const SAIDA = join(process.cwd(), 'release-apk');

const keystore = join(CHAVES, 'entregador.jks');
const arquivoSenha = join(CHAVES, 'entregador-senha.txt');
const arquivoVersao = join(CHAVES, 'entregador-versao.txt');
const keytool = join(JDK, 'bin', 'keytool.exe');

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
const versao = process.argv[2] || `1.0.${codigo - 1}`;

const impressao = execFileSync(keytool, [
  '-list',
  '-v',
  '-keystore',
  keystore,
  '-alias',
  'entregador',
  '-storepass',
  senha
])
  .toString()
  .match(/SHA256:\s*([0-9A-F:]+)/)[1];

const manifesto = await TwaManifest.fromWebManifest(`https://${HOST}/entregador.webmanifest`);
Object.assign(manifesto, {
  packageId: PACOTE,
  name: 'Entregador DDQ',
  launcherName: 'Entregador DDQ',
  startUrl: '/entregador',
  appVersionCode: codigo,
  appVersionName: versao,
  fallbackType: 'webview',
  enableNotifications: true,
  signingKey: { path: keystore, alias: 'entregador' },
  fingerprints: [{ name: 'ddq', value: impressao }]
});

// Um Gradle ainda aberto segura os arquivos do projeto anterior.
if (existsSync(join(PROJETO, 'gradlew.bat')))
  execFileSync(join(PROJETO, 'gradlew.bat'), ['--stop'], {
    cwd: PROJETO,
    env: { ...process.env, JAVA_HOME: JDK },
    shell: true
  });
rmSync(PROJETO, { recursive: true, force: true });
const log = new ConsoleLog('apk');
await new TwaGenerator().createTwaProject(PROJETO, manifesto, log);

const config = new Config(JDK, SDK);
const sdk = new AndroidSdkTools(process, config, new JdkHelper(process, config), log);
execFileSync(join(PROJETO, 'gradlew.bat'), ['assembleRelease'], {
  cwd: PROJETO,
  env: sdk.getEnv(),
  stdio: 'inherit',
  shell: true
});

const buildTools = join(
  SDK,
  'build-tools',
  readdirSync(join(SDK, 'build-tools'))
    .sort()
    .reverse()
    .find((v) => v.startsWith('35'))
);
const semAssinar = join(PROJETO, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk');
const alinhado = join(PROJETO, 'alinhado.apk');
mkdirSync(SAIDA, { recursive: true });
const final = join(SAIDA, 'entregador-ddq.apk');
execFileSync(join(buildTools, 'zipalign.exe'), ['-f', '-p', '4', semAssinar, alinhado]);
execFileSync(join(JDK, 'bin', 'java.exe'), [
  '-jar',
  join(buildTools, 'lib', 'apksigner.jar'),
  'sign',
  '--ks',
  keystore,
  '--ks-key-alias',
  'entregador',
  '--ks-pass',
  `pass:${senha}`,
  '--key-pass',
  `pass:${senha}`,
  '--out',
  final,
  alinhado
]);
copyFileSync(final, join(SAIDA, `entregador-ddq-${versao}.apk`));
writeFileSync(arquivoVersao, String(codigo));
writeFileSync(
  join(SAIDA, 'assetlinks.json'),
  JSON.stringify(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: PACOTE, sha256_cert_fingerprints: [impressao] }
      }
    ],
    null,
    2
  )
);
console.log(`\nPronto: ${final} (versão ${versao}, código ${codigo})\nImpressão da chave: ${impressao}`);
