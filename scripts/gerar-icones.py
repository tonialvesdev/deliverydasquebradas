"""
Gera os ícones e as imagens do logo do Delivery das Quebradas a partir de marca/logo-deliverydasquebradas.png
(a arte com o logo completo à esquerda e o ícone quadrado à direita, sobre fundo preto):

    python scripts/gerar-icones.py

Saem daqui:
- public/logo-icone.png (menu do sistema, abertura), favicon-32/48, apple-touch-icon, icon-192/512;
- public/logo-completo.webp (topo da página inicial) e public/og-default.png (imagem do link compartilhado);
- launcher/deliverydq.ico (app do computador, bandeja e instalador).
Se trocar a arte, confira os recortes abaixo (ICONE e COMPLETO), medidos na imagem de 1536 x 1024.
"""
from collections import deque
from pathlib import Path

from PIL import Image

RAIZ = Path(__file__).resolve().parent.parent
ARTE = RAIZ / 'marca' / 'logo-deliverydasquebradas.png'
# Ícone DDQ (coroa sobre "DDQ"): quando existe, é ele o ícone do app, do launcher, da aba e do menu do sistema.
ICONE_DDQ = RAIZ / 'marca' / 'icone-ddq.png'
PUBLICO = RAIZ / 'public'
ICONE = (1095, 277, 1532, 736)  # borda vermelha do ícone, com 2 px de folga
COMPLETO = (0, 40, 1094, 990)


def icone_sem_cantos(arte):
    """Recorta o ícone e deixa transparente o preto de fora da borda vermelha (os cantos arredondados)."""
    ic = arte.crop(ICONE)
    w, h = ic.size
    px = ic.load()
    alfa = Image.new('L', (w, h), 255)
    a = alfa.load()
    fila = deque([(x, 0) for x in range(w)] + [(x, h - 1) for x in range(w)] + [(0, y) for y in range(h)] + [(w - 1, y) for y in range(h)])
    visto = set()
    while fila:
        x, y = fila.popleft()
        if (x, y) in visto or not (0 <= x < w and 0 <= y < h):
            continue
        visto.add((x, y))
        if max(px[x, y]) > 60:
            continue
        a[x, y] = 0
        fila.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    rgba = ic.convert('RGBA')
    rgba.putalpha(alfa)
    lado = max(w, h)
    quadrado = Image.new('RGBA', (lado, lado), (0, 0, 0, 0))
    quadrado.paste(rgba, ((lado - w) // 2, (lado - h) // 2), rgba)
    return quadrado


def icone_ddq():
    """O ícone DDQ num quadrado com cantos arredondados (fundo preto da arte, cantos transparentes)."""
    from PIL import ImageDraw

    arte = Image.open(ICONE_DDQ).convert('RGBA')
    lado = min(arte.size)
    esquerda, topo = (arte.width - lado) // 2, (arte.height - lado) // 2
    quadrado = arte.crop((esquerda, topo, esquerda + lado, topo + lado))
    mascara = Image.new('L', (lado, lado), 0)
    ImageDraw.Draw(mascara).rounded_rectangle((0, 0, lado - 1, lado - 1), radius=round(lado * 0.2), fill=255)
    quadrado.putalpha(mascara)
    return quadrado


def main():
    arte = Image.open(ARTE).convert('RGB')
    ic = icone_ddq() if ICONE_DDQ.exists() else icone_sem_cantos(arte)
    reduzir = lambda lado: ic.resize((lado, lado), Image.LANCZOS)
    reduzir(256).save(PUBLICO / 'logo-icone.png', optimize=True)
    for nome, lado in [('favicon-32.png', 32), ('favicon-48.png', 48), ('icon-192.png', 192), ('icon-512.png', 512)]:
        reduzir(lado).save(PUBLICO / nome, optimize=True)
    # O iPhone não aceita transparência no ícone: fundo preto.
    apple = Image.new('RGB', (180, 180), (0, 0, 0))
    apple.paste(reduzir(180), (0, 0), reduzir(180))
    apple.save(PUBLICO / 'apple-touch-icon.png', optimize=True)
    ic.save(RAIZ / 'launcher' / 'deliverydq.ico', sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])

    completo = arte.crop(COMPLETO)
    largura = 900
    completo.resize((largura, round(completo.height * largura / completo.width)), Image.LANCZOS).save(
        PUBLICO / 'logo-completo.webp', quality=88
    )
    og = Image.new('RGB', (1200, 630), (0, 0, 0))
    altura = 600
    menor = completo.resize((round(completo.width * altura / completo.height), altura), Image.LANCZOS)
    og.paste(menor, ((1200 - menor.width) // 2, 15))
    og.save(PUBLICO / 'og-default.png', optimize=True)
    print('Ícones gerados.')


if __name__ == '__main__':
    main()
