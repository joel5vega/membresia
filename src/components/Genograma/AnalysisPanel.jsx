import React, { useMemo, useState } from 'react';
import {
  X, Network, Users, GitBranch, AlertTriangle,
  Download, BarChart2, Search, Link2, Layers
} from 'lucide-react';

const FRIENDSHIP = 'amistad';

const getGroup = (p) => p?.clase || p?.cluster || 'Sin grupo';

const normId = (id) => String(id ?? '').trim().toLowerCase();

function buildNetwork(people, edges) {
  const ids = new Set(people.map(p => p.id));
  const friendshipEdges = edges.filter(
    e => e.tipo === FRIENDSHIP && ids.has(e.source) && ids.has(e.target)
  );

  const adj = new Map(people.map(p => [p.id, new Set()]));
  const directed = new Map(people.map(p => [p.id, new Set()]));
  const indegree = new Map(people.map(p => [p.id, 0]));
  const outdegree = new Map(people.map(p => [p.id, 0]));

  friendshipEdges.forEach(e => {
    if (e.source === e.target) return;

    directed.get(e.source)?.add(e.target);
    adj.get(e.source)?.add(e.target);
    adj.get(e.target)?.add(e.source);
  });

  // El grafo dirigido conserva las nominaciones originales.
  // Se deduplican nominaciones por pareja para los cálculos.
  directed.forEach((targets, source) => {
    targets.forEach(target => {
      outdegree.set(source, outdegree.get(source) + 1);
      indegree.set(target, indegree.get(target) + 1);
    });
  });

  return {
    friendshipEdges,
    adj,
    directed,
    indegree,
    outdegree
  };
}

function connectedComponents(adj) {
  const visited = new Set();
  const components = [];

  for (const start of adj.keys()) {
    if (visited.has(start)) continue;

    const stack = [start];
    const component = [];
    visited.add(start);

    while (stack.length) {
      const current = stack.pop();
      component.push(current);

      for (const neighbor of adj.get(current) || []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          stack.push(neighbor);
        }
      }
    }

    components.push(component);
  }

  return components;
}

// Brandes para betweenness centrality en grafo no dirigido,
// no ponderado.
function betweennessCentrality(adj) {
  const centrality = new Map(
    [...adj.keys()].map(id => [id, 0])
  );

  for (const source of adj.keys()) {
    const stack = [];
    const pred = new Map();
    const sigma = new Map();
    const dist = new Map();
    const delta = new Map();

    for (const id of adj.keys()) {
      pred.set(id, []);
      sigma.set(id, 0);
      dist.set(id, -1);
      delta.set(id, 0);
    }

    sigma.set(source, 1);
    dist.set(source, 0);

    const queue = [source];

    while (queue.length) {
      const v = queue.shift();
      stack.push(v);

      for (const w of adj.get(v) || []) {
        if (dist.get(w) < 0) {
          queue.push(w);
          dist.set(w, dist.get(v) + 1);
        }

        if (dist.get(w) === dist.get(v) + 1) {
          sigma.set(w, sigma.get(w) + sigma.get(v));
          pred.get(w).push(v);
        }
      }
    }

    while (stack.length) {
      const w = stack.pop();

      for (const v of pred.get(w)) {
        const contribution =
          (sigma.get(v) / sigma.get(w)) * (1 + delta.get(w));

        delta.set(v, delta.get(v) + contribution);
      }

      if (w !== source) {
        centrality.set(
          w,
          centrality.get(w) + delta.get(w)
        );
      }
    }
  }

  // Normalización para grafos no dirigidos.
  const n = adj.size;
  const scale = n > 2 ? 1 / ((n - 1) * (n - 2) / 2) : 0;

  centrality.forEach((value, id) => {
    centrality.set(id, value * scale);
  });

  return centrality;
}

// Algoritmo Tarjan para puntos de articulación.
function articulationPoints(adj) {
  const visited = new Set();
  const disc = new Map();
  const low = new Map();
  const parent = new Map();
  const result = new Set();
  let time = 0;

  function dfs(u) {
    visited.add(u);
    disc.set(u, ++time);
    low.set(u, time);

    let children = 0;

    for (const v of adj.get(u) || []) {
      if (!visited.has(v)) {
        children++;
        parent.set(v, u);
        dfs(v);

        low.set(u, Math.min(low.get(u), low.get(v)));

        if (!parent.has(u) && children > 1) {
          result.add(u);
        }

        if (parent.has(u) && low.get(v) >= disc.get(u)) {
          result.add(u);
        }
      } else if (parent.get(u) !== v) {
        low.set(u, Math.min(low.get(u), disc.get(v)));
      }
    }
  }

  for (const id of adj.keys()) {
    if (!visited.has(id)) dfs(id);
  }

  return result;
}

function analyze(people, edges) {
  const network = buildNetwork(people, edges);
  const { adj, directed, indegree, outdegree } = network;

  const components = connectedComponents(adj);
  const componentOf = new Map();

  components.forEach((component, index) => {
    component.forEach(id => componentOf.set(id, index));
  });

  const betweenness = betweennessCentrality(adj);
  const articulation = articulationPoints(adj);

  const peopleById = new Map(people.map(p => [p.id, p]));

  const metrics = people.map(p => {
    const id = p.id;
    const neighbors = [...(adj.get(id) || [])];
    const received = indegree.get(id) || 0;
    const sent = outdegree.get(id) || 0;

    const external = neighbors.filter(
      n => getGroup(peopleById.get(n)) !== getGroup(p)
    ).length;

    const reciprocal = neighbors.filter(
      n => directed.get(n)?.has(id)
    ).length;

    const component = components[componentOf.get(id)] || [];

    return {
      ...p,
      degree: neighbors.length,
      indegree: received,
      outdegree: sent,
      reciprocal,
      external,
      externalRatio: neighbors.length
        ? external / neighbors.length
        : 0,
      betweenness: betweenness.get(id) || 0,
      articulation: articulation.has(id),
      componentId: componentOf.get(id),
      componentSize: component.length,
      isolated: neighbors.length === 0
    };
  });

  return {
    metrics,
    components,
    componentOf,
    friendshipEdges: network.friendshipEdges,
    adj,
    directed
  };
}

const fmt = (n) => Number(n || 0).toLocaleString('es-BO');
const pct = (n) => `${(n * 100).toFixed(1)}%`;

export default function AnalysisPanel({
  people = [],
  edges = [],
  onClose,
  onPickPerson
}) {
  const [tab, setTab] = useState('panorama');
  const [search, setSearch] = useState('');

  const analysis = useMemo(
    () => analyze(people, edges),
    [people, edges]
  );

  const {
    metrics,
    components,
    friendshipEdges
  } = analysis;

  const total = people.length;
  const connected = metrics.filter(p => p.degree > 0).length;
  const noIncoming = metrics.filter(p => p.indegree === 0);
  const isolated = metrics.filter(p => p.isolated);
  const articulation = metrics.filter(p => p.articulation);

  const largestComponent = components.length
    ? Math.max(...components.map(c => c.length))
    : 0;

  const mutualPairs = friendshipEdges.filter(e =>
    analysis.directed.get(e.target)?.has(e.source)
  ).length;

  // Ranking exploratorio, no ranking de liderazgo.
  const bridgeRanking = [...metrics].sort(
    (a, b) => b.betweenness - a.betweenness
  );

  const lowConnectivity = [...metrics].sort((a, b) =>
    a.indegree - b.indegree ||
    a.degree - b.degree
  );

  const searchFilter = list => list.filter(p =>
    normId(p.nombre).includes(normId(search))
  );

  const exportCSV = () => {
    const headers = [
      'Nombre',
      'Clase',
      'Amigos_conectados',
      'Nominaciones_recibidas',
      'Nominaciones_emitidas',
      'Reciprocas',
      'Conexiones_intergrupales',
      'Proporcion_intergrupal',
      'Betweenness',
      'Punto_articulacion',
      'Tamano_componente',
      'Componente',
      'Sin_conexiones'
    ];

    const rows = metrics.map(p => [
      p.nombre,
      getGroup(p),
      p.degree,
      p.indegree,
      p.outdegree,
      p.reciprocal,
      p.external,
      p.externalRatio.toFixed(4),
      p.betweenness.toFixed(6),
      p.articulation ? 'Sí' : 'No',
      p.componentSize,
      p.componentId,
      p.isolated ? 'Sí' : 'No'
    ]);

    const csv = [
      headers,
      ...rows
    ].map(row =>
      row.map(value =>
        `"${String(value ?? '').replace(/"/g, '""')}"`
      ).join(',')
    ).join('\n');

    const blob = new Blob(
      ['\uFEFF' + csv],
      { type: 'text/csv;charset=utf-8' }
    );

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'analisis_red_social.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const tabs = [
    { id: 'panorama', label: 'Panorama', icon: BarChart2 },
    { id: 'puentes', label: 'Puentes', icon: GitBranch },
    { id: 'conexion', label: 'Conectividad', icon: Users },
    { id: 'estructura', label: 'Estructura', icon: Layers }
  ];

  const metricCard = (label, value, sub, color = '#fff') => (
    <div style={card}>
      <div style={muted}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color, marginTop: 6 }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>{sub}</div>}
    </div>
  );

  const personRow = (p, extra, badge) => (
    <button
      key={p.id}
      onClick={() => onPickPerson?.(p)}
      style={rowButton}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, color: '#fff', fontWeight: 600 }}>
          {p.nombre}
        </div>
        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 3 }}>
          {getGroup(p)}
        </div>
      </div>

      {badge && (
        <div style={{
          background: badge.color || '#263238',
          color: badge.textColor || '#fff',
          borderRadius: 6,
          padding: '4px 8px',
          fontSize: 11,
          whiteSpace: 'nowrap'
        }}>
          {badge.label}
        </div>
      )}

      <div style={{ textAlign: 'right', minWidth: 64 }}>
        <div style={{ fontWeight: 800, color: '#fff' }}>{extra}</div>
        <div style={{ fontSize: 10, color: '#64748b' }}>conexiones</div>
      </div>
    </button>
  );

  return (
    <div style={panel}>
      <header style={header}>
        <div>
          <h2 style={{ margin: 0, fontSize: 18, display: 'flex', gap: 8, alignItems: 'center' }}>
            <Network color="#00aba9" size={20} />
            Análisis de red
          </h2>
          <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 5 }}>
            Amistades · Teoría de grafos
          </div>
        </div>
        <button onClick={onClose} style={closeButton}>
          <X size={20} />
        </button>
      </header>

      <div style={tabBar}>
        {tabs.map(t => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              style={{
                ...tabButton,
                color: tab === t.id ? '#00aba9' : '#94a3b8',
                borderBottom: tab === t.id ? '2px solid #00aba9' : '2px solid transparent'
              }}
            >
              <Icon size={14} />
              {t.label}
            </button>
          );
        })}
      </div>

      <div style={{ overflowY: 'auto', flex: 1, paddingBottom: 16 }}>

        {/* PANORAMA */}
        {tab === 'panorama' && (
          <>
            <div style={grid}>
              {metricCard('Personas analizadas', fmt(total), 'Nodos')}
              {metricCard('Con conexiones', fmt(connected), `${pct(total ? connected / total : 0)} de la población`, '#00aba9')}
              {metricCard('Nominaciones', fmt(friendshipEdges.length), 'Aristas registradas', '#f59e0b')}
              {metricCard('Componentes', fmt(components.length), 'Segmentos conectados', '#60a5fa')}
            </div>

            <div style={grid}>
              {metricCard('Sin conexiones', fmt(isolated.length), 'Grado = 0', '#f87171')}
              {metricCard('Sin nominaciones recibidas', fmt(noIncoming.length), 'Indegree = 0', '#fbbf24')}
              {metricCard('Puntos de articulación', fmt(articulation.length), 'En la red no dirigida', '#c084fc')}
              {metricCard('Componente mayor', fmt(largestComponent), `${pct(total ? largestComponent / total : 0)} de la red`, '#34d399')}
            </div>

            <div style={card}>
              <h3 style={title}>Reciprocidad</h3>
              <p style={paragraph}>
                {fmt(mutualPairs)} nominaciones tienen contraparte recíproca
                en la red.
              </p>
              <p style={paragraph}>
                La reciprocidad se calcula cuando A nomina a B y B también
                nomina a A.
              </p>
            </div>

            <div style={notice}>
              <AlertTriangle size={16} />
              <div>
                <strong>Interpretación prudente</strong>
                <p style={{ margin: '6px 0 0' }}>
                  Las métricas reflejan las amistades registradas y la vista
                  actualmente analizada. No equivalen a aislamiento social,
                  liderazgo ni calidad de las relaciones.
                </p>
              </div>
            </div>
          </>
        )}

        {/* PUENTES */}
        {tab === 'puentes' && (
          <>
            <div style={notice}>
              <GitBranch size={16} />
              <div>
                <strong>Puentes estructurales</strong>
                <p style={{ margin: '6px 0 0' }}>
                  La intermediación estima cuántos caminos más cortos entre
                  personas pasan por cada nodo.
                </p>
              </div>
            </div>

            <h3 style={title}>Mayor intermediación</h3>
            <p style={paragraph}>
              Ordenadas por betweenness centrality normalizada.
            </p>

            {bridgeRanking.slice(0, 15).map((p, i) =>
              personRow(
                p,
                p.betweenness.toFixed(4),
                { label: `#${i + 1}`, color: '#164e63' }
              )
            )}

            <h3 style={title}>Puntos de articulación</h3>
            <p style={paragraph}>
              Personas que, al retirarse hipotéticamente del grafo,
              aumentarían el número de componentes conectados.
            </p>

            {articulation.length === 0
              ? <p style={muted}>No se detectaron puntos de articulación.</p>
              : articulation
                  .sort((a, b) => b.betweenness - a.betweenness)
                  .map(p =>
                    personRow(
                      p,
                      p.degree,
                      { label: 'Articulación', color: '#7c2d12' }
                    )
                  )
            }
          </>
        )}

        {/* CONECTIVIDAD */}
        {tab === 'conexion' && (
          <>
            <div style={notice}>
              <AlertTriangle size={16} />
              <div>
                <strong>Indicadores de baja conectividad</strong>
                <p style={{ margin: '6px 0 0' }}>
                  No son diagnósticos de aislamiento. Indican que una persona
                  tiene pocas o ninguna conexión registrada.
                </p>
              </div>
            </div>

            <div style={searchBox}>
              <Search size={15} color="#64748b" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar persona..."
                style={input}
              />
            </div>

            <h3 style={title}>Sin nominaciones recibidas</h3>
            <p style={paragraph}>
              Estas personas no fueron nombradas como amigas por ninguna
              persona en la red analizada.
            </p>

            {searchFilter(noIncoming)
              .map(p =>
                personRow(
                  p,
                  p.degree,
                  {
                    label: p.isolated ? 'Sin conexiones' : 'No nominada',
                    color: p.isolated ? '#7f1d1d' : '#78350f'
                  }
                )
              )}

            <h3 style={title}>Menor conectividad registrada</h3>
            {searchFilter(lowConnectivity.slice(0, 30))
              .map(p =>
                personRow(
                  p,
                  p.degree,
                  {
                    label: `${p.indegree} recibidas`,
                    color: '#334155'
                  }
                )
              )}
          </>
        )}

        {/* ESTRUCTURA */}
        {tab === 'estructura' && (
          <>
            <div style={grid}>
              {metricCard('Componentes', components.length, 'Subredes')}
              {metricCard('Personas', total, 'Nodos')}
              {metricCard('Amistades', friendshipEdges.length, 'Nominaciones')}
              {metricCard('Reciprocidad', mutualPairs, 'Nominaciones recíprocas')}
            </div>

            <h3 style={title}>Componentes de la red</h3>
            <p style={paragraph}>
              Los componentes representan segmentos en los que todas las
              personas pueden conectarse mediante algún camino.
            </p>

            {[...components]
              .sort((a, b) => b.length - a.length)
              .map((component, index) => (
                <div key={index} style={componentRow}>
                  <div>
                    <strong>Componente {index + 1}</strong>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                      {component.length} personas
                    </div>
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>
                    {pct(total ? component.length / total : 0)}
                  </div>
                </div>
              ))}
          </>
        )}
      </div>

      <footer style={footer}>
        <button onClick={exportCSV} style={exportButton}>
          <Download size={16} />
          Exportar análisis CSV
        </button>
      </footer>
    </div>
  );
}

const panel = {
  position: 'absolute',
  top: 16,
  right: 16,
  width: 'min(440px, calc(100vw - 32px))',
  maxHeight: 'calc(100vh - 32px)',
  display: 'flex',
  flexDirection: 'column',
  background: 'rgba(15,15,15,0.97)',
  backdropFilter: 'blur(12px)',
  border: '1px solid #333',
  borderRadius: 14,
  color: '#fff',
  zIndex: 50,
  boxShadow: '0 10px 40px rgba(0,0,0,0.5)',
  overflow: 'hidden'
};

const header = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: 18,
  borderBottom: '1px solid #262626'
};

const closeButton = {
  background: 'none',
  border: 0,
  color: '#94a3b8',
  cursor: 'pointer'
};

const tabBar = {
  display: 'flex',
  overflowX: 'auto',
  borderBottom: '1px solid #262626'
};

const tabButton = {
  flex: 1,
  minWidth: 90,
  padding: '12px 8px',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  gap: 6,
  background: 'transparent',
  border: 0,
  fontSize: 11,
  cursor: 'pointer'
};

const grid = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 10,
  padding: 12
};

const card = {
  background: '#1a1a1a',
  padding: 14,
  borderRadius: 10,
  border: '1px solid #2a2a2a'
};

const muted = {
  fontSize: 11,
  color: '#94a3b8'
};

const title = {
  margin: '20px 0 8px',
  fontSize: 13,
  color: '#cbd5e1',
  textTransform: 'uppercase',
  letterSpacing: 0.8
};

const paragraph = {
  fontSize: 12,
  lineHeight: 1.6,
  color: '#94a3b8'
};

const notice = {
  display: 'flex',
  gap: 10,
  background: '#17212b',
  border: '1px solid #293b4a',
  borderRadius: 10,
  padding: 12,
  margin: 12,
  color: '#cbd5e1',
  fontSize: 12,
  lineHeight: 1.5
};

const rowButton = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  width: '100%',
  textAlign: 'left',
  background: '#1a1a1a',
  border: '1px solid #2a2a2a',
  borderRadius: 8,
  padding: 12,
  marginBottom: 6,
  cursor: 'pointer'
};

const searchBox = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  background: '#1a1a1a',
  border: '1px solid #333',
  borderRadius: 8,
  padding: 10,
  margin: 12
};

const input = {
  background: 'transparent',
  border: 0,
  outline: 0,
  color: '#fff',
  width: '100%',
  fontSize: 13
};

const componentRow = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: 12,
  background: '#1a1a1a',
  border: '1px solid #2a2a2a',
  borderRadius: 8,
  marginBottom: 6
};

const footer = {
  padding: 12,
  borderTop: '1px solid #262626'
};

const exportButton = {
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  gap: 8,
  width: '100%',
  background: '#164e63',
  border: '1px solid #0e7490',
  padding: 12,
  borderRadius: 8,
  color: '#fff',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer'
};