"""
Gera todos os ícones do MaisPedidos a partir do logo oficial (marca/logo-maispedidos.png, fundo preto com brilho).

    python scripts/gerar-icones.py        (precisa do Pillow: pip install pillow)

Saem daqui:
- public/favicon-32.png, favicon-48.png, apple-touch-icon.png, icon-192.png, icon-512.png (aba, celular, notificações);
- launcher/maispedido.ico (app do computador, bandeja, instalador e launcher);
- public/og-default.png (imagem do link compartilhado: o logo novo no quadro escuro).

O símbolo dentro das telas (public/favicon.svg e a barra de título do app) é desenho vetorial, feito à mão no mesmo
estilo; não sai deste script.
"""
from pathlib import Path

from PIL import Image, ImageDraw

RAIZ = Path(__file__).resolve().parent.parent
FONTE = RAIZ / 'marca' / 'logo-maispedidos.png'


def logo_quadrado(folga: float) -> Image.Image:
    """O logo recortado em quadrado sobre o preto, com uma folga em volta (fração do lado)."""
    im = Image.open(FONTE).convert('RGB')
    forte = im.point(lambda v: 255 if v > 60 else 0).convert('L').getbbox()
    x0, y0, x1, y1 = forte
    lado = max(x1 - x0, y1 - y0)
    lado = int(lado * (1 + 2 * folga))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    quadro = Image.new('RGB', (lado, lado), (0, 0, 0))
    quadro.paste(im, (int(lado / 2 - cx), int(lado / 2 - cy)))
    return quadro


def sem_fundo(im: Image.Image) -> Image.Image:
    """Tira o preto: a transparência vem do brilho de cada ponto (o brilho em volta vira uma luz suave)."""
    rgba = Image.new('RGBA', im.size)
    px = im.load()
    out = rgba.load()
    for y in range(im.size[1]):
        for x in range(im.size[0]):
            r, g, b = px[x, y]
            a = max(r, g, b)
            if a == 0:
                out[x, y] = (0, 0, 0, 0)
            else:
                out[x, y] = (min(255, r * 255 // a), min(255, g * 255 // a), min(255, b * 255 // a), a)
    return rgba


def main():
    # Ícones de app: logo sobre o preto. Os grandes têm mais folga (o celular corta as bordas em círculo).
    pequeno = logo_quadrado(0.04)
    grande = logo_quadrado(0.14)
    publico = RAIZ / 'public'
    for nome, tamanho, base in [
        ('favicon-32.png', 32, pequeno),
        ('favicon-48.png', 48, pequeno),
        ('apple-touch-icon.png', 180, grande),
        ('icon-192.png', 192, grande),
        ('icon-512.png', 512, grande),
    ]:
        base.resize((tamanho, tamanho), Image.LANCZOS).save(publico / nome, optimize=True)

    # Ícone do Windows (app do computador, bandeja, instalador e launcher): vários tamanhos no mesmo arquivo.
    ico = logo_quadrado(0.06).resize((256, 256), Image.LANCZOS)
    ico.save(RAIZ / 'launcher' / 'maispedido.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

    # Imagem do link compartilhado: o quadro escuro da esquerda ganha o logo novo, o resto continua igual.
    og = Image.open(publico / 'og-default.png').convert('RGB')
    caixa = (92, 167, 388, 463)  # miolo do quadro escuro
    cor = og.getpixel((100, 300))
    ImageDraw.Draw(og).rounded_rectangle(caixa, radius=36, fill=cor)
    marca = sem_fundo(logo_quadrado(0.02).resize((250, 250), Image.LANCZOS))
    cx, cy = (caixa[0] + caixa[2]) // 2, (caixa[1] + caixa[3]) // 2
    og.paste(marca, (cx - 125, cy - 125), marca)
    og.save(publico / 'og-default.png', optimize=True)
    print('Ícones gerados.')


if __name__ == '__main__':
    main()
