import './shared/bench.css';
import { parseBenchConfig } from './shared/graph';

async function bootstrap() {
  const root = document.getElementById('root');
  if (!root) throw new Error('Missing #root');

  const config = parseBenchConfig(window.location.search);
  if (config.engine === 'naviiflow' || config.engine === 'naviiflow-cull') {
    const { mountSolidArm } = await import('./solid/SolidArm');
    mountSolidArm(root, config);
  } else {
    const { mountReactArm } = await import('./react/ReactArm');
    mountReactArm(root, config);
  }
}

void bootstrap();
