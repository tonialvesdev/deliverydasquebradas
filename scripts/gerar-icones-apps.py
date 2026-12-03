"""
Gera os ícones dos apps separados a partir de marca/icones-apps/original-central-e-entregador.webp (a arte com o
ícone da Central à esquerda e o do Entregador à direita, sobre fundo preto):

    python scripts/gerar-icones-apps.py

Saem daqui:
- marca/icones-apps/central.png e entregador.png (1024 px, cantos transparentes);
- launcher/central.ico (launcher da Central no Windows: atalho, barra de tarefas e instalador);
- public/central-*.png (aba do navegador em /central);
- public/entregador-*.png (app do entregador: ícone instalado no celular, aba e marca no topo).
O ícone do gestor (launcher/deliverydq.ico, public/icon-*.png) continua vindo de scripts/gerar-icones.py.
"""
from pathlib import Path

from PIL import Image, ImageDraw

RAIZ = Path(__file__).resolve().parent.parent
PASTA = RAIZ / 'marca' / 'icones-apps'
ARTE = PASTA / 'original-central-e-entregador.webp'
PUBLICO = RAIZ / 'public'


def recorte_pela_borda(metade, deslocamento_x):
    """Caixa da borda do ícone: os pixels claros (a moldura e o conteúdo), sem o brilho fraco de fora."""
    cinza = metade.convert('L').point(lambda valor: 255 if valor > 110 else 0)
    caixa = cinza.getbbox()
    esquerda, topo, direita, baixo = caixa
    return (esquerda + deslocamento_x, topo, direita + deslocamento_x, baixo)


def icone(arte, caixa):
    """Quadrado com cantos arredondados transparentes (o raio acompanha a moldura da arte)."""
    esquerda, topo, direita, baixo = caixa
    lado = max(direita - esquerda, baixo - topo)
    centro_x, centro_y = (esquerda + direita) / 2, (topo + baixo) / 2
    quadrado = arte.crop(
        (round(centro_x - lado / 2), round(centro_y - lado / 2), round(centro_x + lado / 2), round(centro_y + lado / 2))
    ).convert('RGBA')
    mascara = Image.new('L', quadrado.size, 0)
    ImageDraw.Draw(mascara).rounded_rectangle(
        (0, 0, quadrado.width - 1, quadrado.height - 1), radius=round(quadrado.width * 0.16), fill=255
    )
    quadrado.putalpha(mascara)
    return quadrado.resize((1024, 1024), Image.LANCZOS)


def sem_transparencia(imagem, lado):
    """O iPhone não aceita transparência no ícone: fundo preto."""
    fundo = Image.new('RGB', (lado, lado), (0, 0, 0))
    menor = imagem.resize((lado, lado), Image.LANCZOS)
    fundo.paste(menor, (0, 0), menor)
    return fundo


def main():
    arte = Image.open(ARTE).convert('RGB')
    meio = arte.width // 2
    central = icone(arte, recorte_pela_borda(arte.crop((0, 0, meio, arte.height)), 0))
    entregador = icone(arte, recorte_pela_borda(arte.crop((meio, 0, arte.width, arte.height)), meio))
    central.save(PASTA / 'central.png', optimize=True)
    entregador.save(PASTA / 'entregador.png', optimize=True)

    reduzir = lambda imagem, lado: imagem.resize((lado, lado), Image.LANCZOS)
    central.save(RAIZ / 'launcher' / 'central.ico', sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
    for lado in (32, 48, 192):
        reduzir(central, lado).save(PUBLICO / f'central-{lado}.png', optimize=True)

    for lado in (32, 48, 96, 192, 512):
        reduzir(entregador, lado).save(PUBLICO / f'entregador-{lado}.png', optimize=True)
    sem_transparencia(entregador, 180).save(PUBLICO / 'entregador-apple-touch.png', optimize=True)
    print('Ícones da Central e do Entregador gerados.')


if __name__ == '__main__':
    main()
