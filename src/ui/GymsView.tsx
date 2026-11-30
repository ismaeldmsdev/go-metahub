import { useMemo, useState } from 'preact/hooks';
import type { GymData, GymPokemon, Translations } from '../data/models';
import { formatDate } from '../domain/freshness';
import {
  attackersOf,
  countGymTiers,
  countPercentiles,
  filterAttackers,
  filterDefenders,
  GYM_GROUPS,
  GYM_TIERS,
  gymMove,
  PRESENCES,
  rankDefenders,
  tieBlocks,
  type AttackerFilters,
  type AttackerGroup,
  type GymAttacker,
  type GymDefender,
  type GymGroup,
  type GymTier,
  type Presence,
} from '../domain/gyms';
import { moveName, pvpLabel, typeName, TYPES } from '../domain/names';
import { spriteId } from '../domain/sprites';
import { Caveat, External, Move, MoveLegend, Placeholder, SourceStatus, Weaknesses } from './common';
import { Head, liftForKeyboard, Pin, type FilterGroup } from './frame';
import type { Sources } from './hooks';
import { PokemonImage } from './PokemonImage';
import { RankCard } from './RankCard';

const PAGE = 30;

/** «S+» no puede ser parte de un nombre de clase. */
export const tierClass = (tier: GymTier): string => `tier tier-${tier === 'S+' ? 'Splus' : tier}`;

const decimal = (value: number, digits: number): string =>
  value.toLocaleString('es', { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'always' });

export const PRESENCE_NAMES: Record<GymGroup, Record<Presence, string>> = {
  mega: { with: 'Con megas', without: 'Sin megas', only: 'Solo megas' },
  shadow: { with: 'Con oscuros', without: 'Sin oscuros', only: 'Solo oscuros' },
  legendary: { with: 'Con legendarios', without: 'Sin legendarios', only: 'Solo legendarios' },
};

export const GROUP_LABELS: Record<GymGroup, string> = { mega: 'Megas', shadow: 'Oscuros', legendary: 'Legendarios' };

const NO_FILTERS: AttackerFilters = {
  tier: 'all',
  type: 'all',
  mega: 'with',
  shadow: 'with',
  legendary: 'with',
  search: '',
};

// Se recuerdan mientras la aplicación está abierta.
let rememberedAttackers = NO_FILTERS;
let rememberedDefenders = { type: 'all', search: '' };

export const typeGroup = (label: string, all: string, prefix: string, value: string, onChange: (type: string) => void): FilterGroup => ({
  label,
  value,
  prefix: value === 'all' ? '' : prefix,
  onChange,
  options: [{ value: 'all', name: all }, ...Object.keys(TYPES).map((type) => ({ value: type, name: typeName(type) }))],
});

/** Megas, oscuros y legendarios: con, sin o solo ellos. */
export const presenceGroups = (
  value: Record<GymGroup, Presence>,
  onChange: (part: Partial<Record<GymGroup, Presence>>) => void,
): FilterGroup[] =>
  GYM_GROUPS.map((group) => ({
    label: GROUP_LABELS[group],
    value: value[group],
    onChange: (id) => onChange({ [group]: id as Presence }),
    options: PRESENCES.map((id) => ({ value: id, name: PRESENCE_NAMES[group][id] })),
  }));

export const tierGroup = <T extends GymTier>(
  tiers: readonly T[],
  counts: Record<T, number> | undefined,
  value: T | 'all',
  onChange: (tier: T | 'all') => void,
): FilterGroup => ({
  label: 'Tier',
  prefix: 'Tier ',
  value,
  onChange: (id) => onChange(id as T | 'all'),
  options: [
    { value: 'all', name: 'Todos' },
    ...tiers.map((tier) => ({
      value: tier,
      name: tier,
      count: counts?.[tier],
      badge: <span class={tierClass(tier)}>{tier}</span>,
    })),
  ],
});

interface TierCellsProps<T extends GymTier> {
  tiers: readonly T[];
  counts: Record<T, number>;
  value: T | 'all';
  onChange: (tier: T | 'all') => void;
  /** Letra y cifra en la misma línea («S 30»), si caben. */
  inline?: boolean;
}

/** Todos los tiers a la vista, en celdas iguales. */
export function TierCells<T extends GymTier>({ tiers, counts, value, onChange, inline = false }: TierCellsProps<T>) {
  return (
    <div class={inline ? 'tier-filter tier-inline' : 'tier-filter'} role="group" aria-label="Tier" style={{ '--n': tiers.length + 1 }}>
      <button type="button" aria-pressed={value === 'all'} onClick={() => onChange('all')}>
        Todos
      </button>
      {tiers.map((tier) => (
        <button key={tier} type="button" aria-pressed={value === tier} onClick={() => onChange(tier)}>
          <span class={tierClass(tier)}>
            <span class="sr-only">Tier </span>
            {tier}
          </span>
          <small>{counts[tier]}</small>
        </button>
      ))}
    </div>
  );
}

interface SearchProps {
  value: string;
  onChange: (search: string) => void;
  label?: string;
}

export function Search({ value, onChange, label = 'Buscar Pokémon' }: SearchProps) {
  return (
    <input
      type="search"
      value={value}
      placeholder={label}
      aria-label={label}
      autocomplete="off"
      enterkeyhint="search"
      onFocus={(e) => liftForKeyboard(e.currentTarget)}
      onInput={(e) => onChange(e.currentTarget.value)}
    />
  );
}

/** Atribución siempre a la vista: origen, licencia, fecha y cambios hechos. */
export function Attribution({ data }: { data: Pick<GymData, 'source'> }) {
  const { source } = data;
  return (
    <p class="note attribution">
      Datos: <External href={source.url}>{source.name}</External> ·{' '}
      <External href={source.licenseUrl}>{source.license}</External> · transformados y resumidos por GO MetaHub ·{' '}
      {formatDate(Date.parse(source.generatedAt))}
    </p>
  );
}

interface CardProps {
  pokemon: GymPokemon;
  sources: Sources;
  tr: Translations | undefined;
}

function Figure({ pokemon, sources, tr }: CardProps) {
  return (
    <PokemonImage
      id={spriteId(pokemon, sources.sprites.data)}
      dex={pokemon.dex}
      type={pokemon.types[0]}
      shadow={pvpLabel(pokemon, tr).shadow}
      pending={sources.sprites.health.level === 'loading'}
    />
  );
}

interface AttackerCardProps extends CardProps {
  pokemon: GymAttacker;
  /** Cuántos comparten su percentil, contándolo a él. */
  tied: number;
}

function AttackerCard({ pokemon, sources, tr, tied }: AttackerCardProps) {
  const { attack } = pokemon;
  return (
    <RankCard
      label={pvpLabel(pokemon, tr)}
      types={pokemon.types}
      figure={<Figure pokemon={pokemon} sources={sources} tr={tr} />}
      tier={
        <span class={tierClass(attack.tier)}>
          <span class="sr-only">Tier </span>
          {attack.tier}
        </span>
      }
      moves={
        <>
          <Move fast name={moveName(gymMove(attack.fast, attack.fastType), tr)} />
          <Move fast={false} name={moveName(gymMove(attack.charged, attack.chargedType), tr)} />
        </>
      }
      value={{ text: decimal(attack.percentile, 1), label: 'Percentil', note: tied > 1 && `Empatan ${tied}` }}
      metrics={[
        ['Puntuación', decimal(attack.score, 2)],
        ['Ataca con', typeName(attack.chargedType)],
      ]}
    />
  );
}

interface TierSectionProps {
  group: AttackerGroup;
  ties: Map<number, number>;
  sources: Sources;
  tr: Translations | undefined;
}

function TierSection({ group, ties, sources, tr }: TierSectionProps) {
  const [shown, setShown] = useState(PAGE);
  const rest = group.entries.length - shown;
  let left = shown;
  const blocks = tieBlocks(group.entries)
    .map(({ percentile, entries }) => {
      const visible = entries.slice(0, Math.max(0, left));
      left -= entries.length;
      return { percentile, entries: visible };
    })
    .filter(({ entries }) => entries.length > 0);
  return (
    <section class="group tier-group">
      <h2>
        <span class={tierClass(group.tier)}>{group.tier}</span>
        Tier {group.tier} <span class="count">{group.entries.length}</span>
        <small>Sin puestos</small>
      </h2>
      {blocks.map(({ percentile, entries }) => {
        const cards = (
          <ul key={entries[0]!.name} class="ranking">
            {entries.map((pokemon) => (
              <AttackerCard
                key={pokemon.name}
                pokemon={pokemon}
                tied={ties.get(pokemon.attack.percentile) ?? 1}
                sources={sources}
                tr={tr}
              />
            ))}
          </ul>
        );
        if (percentile === null) return cards;
        return (
          <section key={percentile} class="tie" aria-label={`Empate en el percentil ${decimal(percentile, 1)}`}>
            <h3>
              Empate en el percentil {decimal(percentile, 1)} <small>Ninguno por delante. Van por tipo de ataque.</small>
            </h3>
            {cards}
          </section>
        );
      })}
      {rest > 0 && (
        <button class="button more" type="button" onClick={() => setShown(shown + PAGE * 2)}>
          Mostrar más ({rest} restantes)
        </button>
      )}
    </section>
  );
}

function AttackersMethod({ data }: { data: GymData }) {
  return (
    <details class="method">
      <summary>Cómo leer estos datos</summary>
      <ul>
        <li>
          <strong>Tier y percentil:</strong> los que publica doctorpokegogo, sin cambios. El tier sale del percentil (de 0 a
          100, más es mejor).
        </li>
        <li>
          <strong>Puntuación:</strong> 10.000 entre los segundos que tarda en ganar tres rondas simuladas al defensor de
          referencia de cada tipo. Como ese defensor cambia, <strong>no sirve para comparar ataques de tipos distintos</strong>.
        </li>
        <li>
          <strong>Movimientos:</strong> solo hay una combinación por Pokémon, la que recomienda la fuente para gimnasios.
        </li>
        <li>
          <strong>Filtro por tipo:</strong> usa el tipo de ese ataque cargado. No es una lista completa de atacantes del tipo:
          un Pokémon puede servir también con otros movimientos que aquí no aparecen.
        </li>
        <li>
          <strong>Orden:</strong> por tier y, dentro, por percentil; los empates, por tipo de ataque. No hay puestos, porque la fuente no ofrece un orden global
          fiable. Incluso en un mismo tipo, percentil y puntuación no siempre ordenan igual; se muestran ambos sin corregir.
        </li>
        <li>
          <strong>Legendarios:</strong> el filtro incluye también singulares y ultraentes.
        </li>
      </ul>
      <p>
        <External href={data.source.methodologyUrl}>Metodología de doctorpokegogo</External> (en inglés). Versión de los datos:{' '}
        {data.source.version}. {data.changes} No se incluyen las formas Gigamax, que fuera de los combates Max son el mismo
        Pokémon, ni las que no pueden combatir en gimnasios: Aegislash, Cramorant, Mimikyu, Minior y Morpeko. Alguna
        recomendación puede requerir una MT élite.
      </p>
    </details>
  );
}

function Attackers({ data, sources }: { data: GymData; sources: Sources }) {
  const [filters, setFilters] = useState(rememberedAttackers);
  const tr = sources.translations.data;
  const change = (part: Partial<AttackerFilters>) => {
    rememberedAttackers = { ...rememberedAttackers, ...part };
    setFilters(rememberedAttackers);
  };
  const all = useMemo(() => attackersOf(data.pokemon), [data]);
  const counts = useMemo(() => countGymTiers(all), [all]);
  const ties = useMemo(() => countPercentiles(all), [all]);
  const groups = useMemo(() => filterAttackers(all, filters, tr), [all, filters, tr]);
  const total = groups.reduce((sum, group) => sum + group.entries.length, 0);
  const key = JSON.stringify(filters);
  const filtered = key !== JSON.stringify(NO_FILTERS);
  return (
    <>
      <Pin
        search={filters.search}
        groups={[
          tierGroup(GYM_TIERS, counts, filters.tier, (tier) => change({ tier })),
          ...presenceGroups(filters, change),
          typeGroup('Tipo del ataque cargado', 'Todo ataque', 'Ataque ', filters.type, (type) => change({ type })),
        ]}
      >
        <Search value={filters.search} onChange={(search) => change({ search })} />
      </Pin>
      <div class="meta">
        <SourceStatus source={sources.gyms} />
        <p class="result-count" role="status">
          {total} Pokémon
          {filtered && (
            <button class="text-button" type="button" onClick={() => change(NO_FILTERS)}>
              Quitar filtros
            </button>
          )}
        </p>
      </div>
      <div class="filters">
        <TierCells tiers={GYM_TIERS} counts={counts} value={filters.tier} onChange={(tier) => change({ tier })} />
        {filters.type !== 'all' && (
          <Caveat summary={`Lista incompleta para el tipo ${typeName(filters.type)}`}>
            <p>
              Solo los que tienen como recomendado un ataque cargado de tipo {typeName(filters.type)}. La fuente da una única
              combinación por Pokémon y faltan los que usan ese tipo con otros movimientos. Tampoco filtra por el tipo del
              defensor.
            </p>
          </Caveat>
        )}
      </div>
      <Caveat summary="S+ no es el mejor contra todo: depende del defensor">
        <p>
          La mejor elección depende del tipo del Pokémon que defiende: contra Blissey, de tipo Normal, conviene un ataque de
          Lucha. No hay un único ganador.
        </p>
      </Caveat>
      <Attribution data={data} />
      <AttackersMethod data={data} />
      {groups.length === 0 ? (
        <p class="empty">Ningún Pokémon coincide con los filtros.</p>
      ) : (
        groups.map((group) => (
          <TierSection key={`${group.tier}-${key}`} group={group} ties={ties} sources={sources} tr={tr} />
        ))
      )}
      <MoveLegend />
    </>
  );
}

function DefenderCard({ pokemon, sources, tr }: CardProps & { pokemon: GymDefender }) {
  return (
    <RankCard
      label={pvpLabel(pokemon, tr)}
      types={pokemon.types}
      figure={<Figure pokemon={pokemon} sources={sources} tr={tr} />}
      rank={pokemon.rank}
      value={{
        text: decimal(pokemon.bulk, 0),
        label: 'Resistencia',
        title: 'Resistencia: defensa base × aguante base',
      }}
    >
      <Weaknesses types={pokemon.types} />
    </RankCard>
  );
}

function DefendersMethod({ data }: { data: GymData }) {
  return (
    <details class="method">
      <summary>Qué Pokémon se incluyen</summary>
      <ul>
        <li>
          <strong>No pueden defender</strong> las megaevoluciones ni las formas primigenias (ayuda oficial), los legendarios,
          los singulares —salvo Meltan y Melmetal— y los ultraentes (Bulbapedia y wiki de Pokémon GO).
        </li>
        <li>
          <strong>Tampoco</strong> Aegislash, Cramorant, Mimikyu, Minior y Morpeko, según la wiki de Pokémon GO, por tener formas
          que solo existen en combate. No hay confirmación oficial, y alguna lista sí incluye a Aegislash.
        </li>
        <li>
          <strong>Oscuros:</strong> sí pueden defender gimnasios, salvo los que tampoco podrían en su forma normal. No llevan
          ficha propia por una <strong>limitación de los datos, no por una prohibición del juego</strong>: la fuente les da la
          misma resistencia que a la forma normal, sin contar el daño extra que reciben en combate.
        </li>
        <li>
          <strong>En cada gimnasio</strong> caben seis defensores, uno por entrenador, sin repetir especie (ayuda oficial). Tampoco se puede
          dejar al compañero activo (wiki).
        </li>
      </ul>
      <p>
        <External href="https://scopelyexplore.helpshift.com/hc/en/5-pokemon-go/faq/1171-battling-at-gyms/">Ayuda oficial</External>
        {' · '}
        <External href="https://bulbapedia.bulbagarden.net/wiki/Gym_(GO)">Bulbapedia</External>
        {' · '}
        <External href="https://pokemongo.fandom.com/wiki/Gym">Wiki de Pokémon GO</External>. Comprobado el 24 de noviembre de
        2026. Versión de los datos: {data.source.version}. {data.changes}
      </p>
    </details>
  );
}

function Defenders({ data, sources }: { data: GymData; sources: Sources }) {
  const [filters, setFilters] = useState(rememberedDefenders);
  const [shown, setShown] = useState(PAGE);
  const tr = sources.translations.data;
  const change = (part: Partial<typeof filters>) => {
    rememberedDefenders = { ...rememberedDefenders, ...part };
    setFilters(rememberedDefenders);
    setShown(PAGE);
  };
  const ranked = useMemo(() => rankDefenders(data.pokemon), [data]);
  const list = useMemo(() => filterDefenders(ranked, filters, tr), [ranked, filters, tr]);
  const filtered = filters.type !== 'all' || filters.search.trim() !== '';
  const rest = list.length - shown;
  return (
    <>
      <Pin
        search={filters.search}
        groups={[typeGroup('Tipo del Pokémon', 'Todo tipo', '', filters.type, (type) => change({ type }))]}
      >
        <Search value={filters.search} onChange={(search) => change({ search })} />
      </Pin>
      <div class="meta">
        <SourceStatus source={sources.gyms} />
        <p class="result-count" role="status">
          {list.length} Pokémon
          {filtered && (
            <button class="text-button" type="button" onClick={() => change({ type: 'all', search: '' })}>
              Quitar filtros
            </button>
          )}
        </p>
      </div>
      <Caveat summary="Clasificación teórica, no una simulación">
        <p>
          <strong>Resistencia = defensa base × aguante base.</strong> Es provisional: no tiene en cuenta movimientos,
          motivación, nivel, tipos ni enfrentamientos concretos.
        </p>
      </Caveat>
      <Attribution data={data} />
      <DefendersMethod data={data} />
      {list.length === 0 ? (
        <p class="empty">
          Ningún Pokémon coincide. Aquí no aparecen los que no pueden defender gimnasios ni los oscuros, que sí pueden pero no
          tienen datos propios.
        </p>
      ) : (
        <ol class="ranking">
          {list.slice(0, shown).map((pokemon) => (
            <DefenderCard key={pokemon.name} pokemon={pokemon} sources={sources} tr={tr} />
          ))}
        </ol>
      )}
      {rest > 0 && (
        <button class="button more" type="button" onClick={() => setShown(shown + PAGE * 2)}>
          Mostrar más ({rest} restantes)
        </button>
      )}
    </>
  );
}

export function GymsView({ sources, section }: { sources: Sources; section: string | null }) {
  const { gyms } = sources;
  const defending = section === 'defensores';
  return (
    <>
      <Head>
        <div class="segmented segmented-2" role="group" aria-label="Clasificación">
          <button type="button" aria-pressed={!defending} onClick={() => (location.hash = 'gimnasios')}>
            Atacantes
          </button>
          <button type="button" aria-pressed={defending} onClick={() => (location.hash = 'gimnasios/defensores')}>
            Defensores
          </button>
        </div>
      </Head>
      {!gyms.data && <SourceStatus source={gyms} />}
            {!sources.translations.data && gyms.data && (
        <p class="note">Las traducciones aún no están disponibles. Se muestran los nombres originales.</p>
      )}
      {!gyms.data ? (
        <Placeholder source={gyms} />
      ) : defending ? (
        <Defenders data={gyms.data} sources={sources} />
      ) : (
        <Attackers data={gyms.data} sources={sources} />
      )}
    </>
  );
}
