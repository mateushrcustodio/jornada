"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

// Dica que abre ao passar o mouse, ao focar pelo teclado ou ao tocar (celular),
// no lugar do `title` nativo, que demora, mostra o cursor de ajuda e às vezes
// nem aparece dentro do iframe do Bitrix24. O balão vai para o <body> com
// posição fixa, para não ser cortado por cards com `overflow: hidden`.
interface Position {
  x: number;
  y: number;
  below: boolean;
}

export function HoverTip({
  content,
  children,
  className,
  ...rest
}: {
  content: ReactNode;
  children: ReactNode;
  className?: string;
} & Record<`data-${string}`, string>) {
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();
  const [position, setPosition] = useState<Position | null>(null);
  const open = () => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    // Abre acima; se não houver espaço no topo da tela, abre abaixo.
    const below = rect.top < 110;
    const half = Math.min(140, window.innerWidth / 2 - 8);
    setPosition({
      x: Math.min(
        Math.max(rect.left + rect.width / 2, half + 8),
        window.innerWidth - half - 8,
      ),
      y: below ? rect.bottom : rect.top,
      below,
    });
  };
  const close = () => setPosition(null);
  const isOpen = position !== null;
  useEffect(() => {
    if (!isOpen) return;
    // A posição é fixa: ao rolar ou redimensionar a tela, o balão acompanha o
    // alvo (no celular a página costuma rolar um pouco ao tocar).
    // Esc fecha mesmo quando a dica abriu pelo mouse (sem foco no alvo).
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("scroll", open, true);
    window.addEventListener("resize", open);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", open, true);
      window.removeEventListener("resize", open);
      window.removeEventListener("keydown", onKey);
    };
    // `open` e `close` só usam a ref e o setter: basta religar ao abrir/fechar.
  }, [isOpen]);
  return (
    <span
      ref={ref}
      className={["hover-tip-anchor", className].filter(Boolean).join(" ")}
      tabIndex={0}
      aria-describedby={position ? id : undefined}
      onPointerEnter={(e) => e.pointerType === "mouse" && open()}
      onPointerLeave={(e) => e.pointerType === "mouse" && close()}
      onFocus={open}
      onBlur={close}
      {...rest}
    >
      {children}
      {position &&
        createPortal(
          <div
            id={id}
            role="tooltip"
            className="hover-tip"
            data-below={position.below || undefined}
            style={{ left: position.x, top: position.y }}
          >
            {content}
          </div>,
          document.body,
        )}
    </span>
  );
}

// Conteúdo padrão da dica: título, linhas "rótulo ... valor" e uma nota.
export function TipBody({
  title,
  rows = [],
  note,
}: {
  title: string;
  rows?: [string, ReactNode][];
  note?: string;
}) {
  return (
    <>
      <span className="hover-tip-title">{title}</span>
      {rows.map(([label, value]) => (
        <span className="hover-tip-row" key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </span>
      ))}
      {note && <span className="hover-tip-note">{note}</span>}
    </>
  );
}
