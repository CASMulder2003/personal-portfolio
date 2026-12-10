/* Transport and accessibility rules reconstructed from the submitted model.
   This module does not run household relocation or population feedback. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TransportModel = factory();
})(globalThis, function () {
  'use strict';
  function createModel(data) {
    const nodes = data.nodes, count = nodes.length;
    const index = new Map(nodes.map((n, i) => [n.id, i]));
    function network(level) {
      const distances = Array.from({length: count}, (_, i) => Array.from({length: count}, (_, j) => i === j ? 0 : Infinity));
      const next = Array.from({length: count}, () => Array(count).fill(null));
      const edges = data.edges.map(e => {
        const a = index.get(e.source), b = index.get(e.target);
        const cost = Math.max(0.05, e.base_impedance - e.improvement_parameter * level / 100);
        distances[a][b] = distances[b][a] = cost;
        next[a][b] = b; next[b][a] = a;
        return {...e, cost};
      });
      for (let k = 0; k < count; k++) for (let i = 0; i < count; i++) for (let j = 0; j < count; j++) {
        const candidate = distances[i][k] + distances[k][j];
        if (candidate < distances[i][j] - 1e-12) {
          distances[i][j] = candidate;
          next[i][j] = next[i][k];
        }
      }
      function route(from, to) {
        let current = index.get(from); const target = index.get(to), path = [from];
        while (current !== target && path.length <= count) {
          current = next[current][target];
          if (current === null) return [];
          path.push(nodes[current].id);
        }
        return path;
      }
      return {edges, distances, route};
    }
    const baseline = network(0);
    function accessibility(net, income) {
      const burden = 1 + (1 - income) * 0.2;
      return nodes.map((_, i) => nodes.reduce((sum, n, j) => sum + n.initial_opportunity / (1 + net.distances[i][j] * burden), 0));
    }
    function compare(level, income) {
      const upgraded = network(level);
      const before = accessibility(baseline, income), after = accessibility(upgraded, income);
      const gains = after.map((v, i) => 100 * (v / before[i] - 1));
      return {baseline, upgraded, before, after, gains};
    }
    return {nodes, index, network, accessibility, compare};
  }
  return {createModel};
});
