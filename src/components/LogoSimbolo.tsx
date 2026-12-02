/**
 * Logo do Delivery das Quebradas. Os arquivos saem de marca/logo-deliverydasquebradas.png pelo
 * scripts/gerar-icones.py: o ícone quadrado (public/logo-icone.png) e o logo completo (public/logo-completo.webp).
 * O logo tem fundo preto, por isso o completo só vai sobre fundo escuro.
 */
export function LogoSimbolo({ className }: { className?: string }) {
  return (
    <img
      className={className}
      src="/logo-icone.png"
      alt=""
      aria-hidden="true"
      width={256}
      height={256}
      decoding="async"
    />
  );
}

/** Logo completo (entregador, favela e o nome), para o topo da página inicial. */
export function LogoCompleto({ className }: { className?: string }) {
  return (
    <img
      className={className}
      src="/logo-completo.webp"
      alt="Delivery das Quebradas"
      width={900}
      height={782}
      decoding="async"
      fetchPriority="high"
    />
  );
}
