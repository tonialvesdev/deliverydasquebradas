import { describe, expect, it } from 'vitest';
import { lerLatestYml } from './Download';

const latest = `version: 0.4.0
files:
  - url: DeliveryDasQuebradas-Setup-0.4.0.exe
    sha512: abc==
    size: 98765432
path: DeliveryDasQuebradas-Setup-0.4.0.exe
sha512: abc==
releaseDate: '2026-11-21T01:00:00.000Z'
`;

describe('latest.yml do instalador', () => {
  it('lê a versão, o arquivo e o tamanho', () => {
    expect(lerLatestYml(latest)).toEqual({
      versao: '0.4.0',
      arquivo: 'DeliveryDasQuebradas-Setup-0.4.0.exe',
      tamanhoMb: 99
    });
  });

  it('aceita o nome entre aspas e sem tamanho', () => {
    expect(lerLatestYml("version: '1.0.0'\npath: 'DeliveryDasQuebradas Setup 1.0.0.exe'\n")).toEqual({
      versao: '1.0.0',
      arquivo: 'DeliveryDasQuebradas Setup 1.0.0.exe',
      tamanhoMb: null
    });
  });

  it('recusa arquivo fora da pasta, que não seja .exe ou ausente', () => {
    expect(lerLatestYml('version: 1.0.0\npath: ../../api/segredo.exe\n')).toBeNull();
    expect(lerLatestYml('version: 1.0.0\npath: instalador.zip\n')).toBeNull();
    expect(lerLatestYml('<!doctype html><html></html>')).toBeNull();
    expect(lerLatestYml('')).toBeNull();
  });
});
