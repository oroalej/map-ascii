import { INTERACTIONS } from './interactions';
import { priorityDiagnostics } from './testing/priority-diagnostics';

priorityDiagnostics({
  name: 'transit',
  transit: true,
  // Whoever is behind a jeepney that loads just past the junction waits at the line, not in the box.
  behindStop: INTERACTIONS.dwell[1],
});
