import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/** Trazos simples de 24×24, como los de la navegación. */
const PATHS = {
  filters: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  back: 'm15 5-7 7 7 7',
  close: 'm6 6 12 12M18 6 6 18',
  search: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13ZM15.300 15.300 20 20',
} as const;

const narrowTouch = () => matchMedia('(max-width: 759px) and (pointer: coarse)').matches;

/**
 * En el móvil, al empezar a escribir, sube la página hasta que la fila fija quede arriba y los resultados justo debajo,
 * para que el teclado no los tape. Si el campo no está en la fila fija, lo sube a él.
 */
export function liftForKeyboard(input: HTMLElement) {
  if (!narrowTouch()) return;
  const own = input.closest<HTMLElement>('.pin');
  // La fila fija acaba aquí cuando ya está pegada arriba.
  const sticky = own ?? document.querySelector<HTMLElement>('.main > .pin');
  const bottom = sticky ? (parseFloat(getComputedStyle(sticky).top) || 0) + sticky.getBoundingClientRect().height : 0;
  const below = own ? (own.nextElementSibling as HTMLElement | null) : input;
  if (!below) return;
  const gap = below.getBoundingClientRect().top - bottom - (own ? 0 : 8);
  if (gap > 0) window.scrollBy(0, gap);
}

const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

export interface FilterGroup {
  label: string;
  /** La primera es la de partida: no cuenta como filtro activo. */
  options: { value: string; name: string; count?: number | null | undefined; badge?: ComponentChildren }[];
  value: string;
  onChange: (value: string) => void;
  /** Se antepone al nombre en la etiqueta de filtro activo: «Tier S». */
  prefix?: string;
}

/** A partir de aquí, las opciones van en cuadrícula. */
const MANY = 8;

const selectedOf = (group: FilterGroup) => group.options.find(({ value }) => value === group.value);
const activeOf = (groups: FilterGroup[]) => groups.filter((group) => group.value !== group.options[0]!.value);
const reset = (groups: FilterGroup[]) => activeOf(groups).forEach((group) => group.onChange(group.options[0]!.value));

/** Parte de la cabecera que se va al desplazarse. */
export const Head = ({ children }: { children: ComponentChildren }) => <div class="head">{children}</div>;

function Sheet({ title, groups, onClose }: { title: string; groups: FilterGroup[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => dialog.current!.showModal(), []);
  const close = () => dialog.current!.close();
  return (
    <dialog
      ref={dialog}
      class="sheet"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div class="sheet-head">
        <h2 class="plain">{title}</h2>
        <button type="button" class="sheet-close" aria-label="Cerrar" onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      <div class="sheet-body">
        {groups.map((group) => (
          <div key={group.label} class="sheet-group" role="group" aria-label={group.label}>
            <p class="sheet-label">{group.label}</p>
            <div class={group.options.length > MANY ? 'options options-many' : 'options'}>
              {group.options.map(({ value, name, count, badge }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={group.value === value}
                  aria-label={name}
                  onClick={() => group.onChange(value)}
                >
                  {badge ?? name}
                  {count !== undefined && count !== null && <small>{count}</small>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div class="sheet-foot">
        <button type="button" class="sheet-clear" disabled={activeOf(groups).length === 0} onClick={() => reset(groups)}>
          Restablecer
        </button>
        <button type="button" class="button" onClick={close}>
          Ver resultados
        </button>
      </div>
    </dialog>
  );
}

function FilterButton({ title, groups }: { title: string; groups: FilterGroup[] }) {
  const [open, setOpen] = useState(false);
  const count = activeOf(groups).length;
  return (
    <>
      <button
        type="button"
        class={count > 0 ? 'filter-button filter-on' : 'filter-button'}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Icon name="filters" />
        {title}
        {count > 0 && (
          <span class="filter-count">
            {count}
            <span class="sr-only"> {count === 1 ? 'activo' : 'activos'}</span>
          </span>
        )}
      </button>
      {open && <Sheet title={title} groups={groups} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Los filtros activos, siempre a la vista y cada uno con su botón para quitarlo. */
function ActiveFilters({ groups }: { groups: FilterGroup[] }) {
  const active = activeOf(groups);
  if (active.length === 0) return null;
  return (
    <div class="chips" role="group" aria-label="Filtros activos">
      {active.map((group) => {
        const name = `${group.prefix ?? ''}${selectedOf(group)?.name ?? group.value}`;
        return (
          <button
            key={group.label}
            type="button"
            aria-label={`Quitar ${name}`}
            onClick={() => group.onChange(group.options[0]!.value)}
          >
            <span>
              {name}
              <Icon name="close" />
            </span>
          </button>
        );
      })}
      {active.length > 1 && (
        <button type="button" class="chips-clear" onClick={() => reset(groups)}>
          <span>Quitar todos</span>
        </button>
      )}
    </div>
  );
}

/** Con la fila fija arriba, al cambiar los filtros la lista empieza justo debajo, sin dejar la vista a media lista. */
function useResultsTop(stamp: string) {
  const pin = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const results = document.querySelector('.main > .tier-group, .main > .ranking, .main > .grid, .main > .empty, .suggested-type');
    if (!pin.current || !results) return;
    const hidden = results.getBoundingClientRect().top - pin.current.getBoundingClientRect().bottom - 10;
    if (hidden < 0) window.scrollBy(0, hidden);
  }, [stamp]);
  return pin;
}

interface PinProps {
  children: ComponentChildren;
  groups?: FilterGroup[];
  title?: string;
  /** Lo escrito en el buscador, si lo hay. */
  search?: string;
  /** El buscador va tras una lupa, en su propia línea, para dejar sitio a lo de `children`. */
  searchBox?: ComponentChildren;
  /** Al cerrar el buscador se vacía. */
  onSearchClose?: () => void;
}

/** La lupa: abre el buscador debajo con el cursor dentro; al cerrarlo, se vacía. */
function SearchToggle({ open, row, onOpen, onClose }: { open: boolean; row: { current: HTMLDivElement | null }; onOpen: () => void; onClose: () => void }) {
  return (
    <button
      type="button"
      class={open ? 'search-toggle search-on' : 'search-toggle'}
      aria-label="Buscar"
      aria-expanded={open}
      aria-controls="pin-search"
      onClick={() => {
        if (open) return onClose();
        // Se muestra y se enfoca en el mismo toque: si no, iOS no abre el teclado.
        const box = row.current!;
        box.hidden = false;
        box.querySelector('input')?.focus();
        onOpen();
      }}
    >
      <Icon name="search" />
    </button>
  );
}

/**
 * La única fila que queda fija al desplazarse. No se anima ni depende de eventos de desplazamiento: todo lo anterior se
 * va con la página. Solo crece si se abre el buscador.
 */
export function Pin({ children, groups, title = 'Filtros', search = '', searchBox, onSearchClose }: PinProps) {
  const pin = useResultsTop(`${search}|${groups?.map(({ value }) => value).join('|') ?? ''}`);
  const row = useRef<HTMLDivElement>(null);
  const [searching, setSearching] = useState(search !== '');
  const open = searching || search !== '';
  return (
    <div ref={pin} class={searchBox ? 'pin pin-tools' : 'pin'}>
      <div class="pin-row">
        {children}
        {searchBox && (
          <SearchToggle
            open={open}
            row={row}
            onOpen={() => setSearching(true)}
            onClose={() => {
              setSearching(false);
              onSearchClose?.();
            }}
          />
        )}
        {groups && <FilterButton title={title} groups={groups} />}
      </div>
      {searchBox && (
        <div ref={row} id="pin-search" class="pin-row pin-search" hidden={!open}>
          {searchBox}
        </div>
      )}
      {groups && <ActiveFilters groups={groups} />}
    </div>
  );
}

interface BackProps {
  href: string;
  label: string;
  title: string;
  lang?: string | undefined;
  /** El título no se repite más abajo. */
  heading?: boolean;
}

/** Volver y dónde se está, en la fila fija. */
export function Back({ href, label, title, lang, heading = false }: BackProps) {
  return (
    <>
      <a class="back" href={href}>
        <Icon name="back" />
        <span class="sr-only">{label}</span>
      </a>
      <div class="pin-title">
        <p aria-hidden="true">{label}</p>
        {heading ? (
          <h2 class="plain" lang={lang}>
            {title}
          </h2>
        ) : (
          <p class="pin-name" lang={lang} aria-hidden="true">
            {title}
          </p>
        )}
      </div>
    </>
  );
}
