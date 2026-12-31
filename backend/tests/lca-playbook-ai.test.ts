import assert from 'assert';
import { cleanAiResult } from '../src/services/lca-playbook-ai.service';

const result = cleanAiResult(
  {
    stages: ['Onboard', 'Adopt'],
    steps: [
      { stage: 'adopt', type: 'exit criterion', title: 'Use three areas', page: 5 },
      { stage: 'Onboard', type: 'Nonsense', title: ' Create the account ', required: false, page: 99 },
      { stage: 'Onboard', title: 'create the account' },
      { stage: 'Onboard', title: '' },
      null,
    ],
  },
  ['Fallback'],
  24,
);

assert.deepStrictEqual(result.stages, ['Onboard', 'Adopt']);
assert.deepStrictEqual(result.steps, [
  { stage: 'Onboard', type: 'Step', title: 'Create the account', details: '', owner: '', required: false, page: null },
  { stage: 'Adopt', type: 'Exit criterion', title: 'Use three areas', details: '', owner: '', required: true, page: 5 },
]);
assert.deepStrictEqual(cleanAiResult({ steps: 'bad' }, ['Onboard'], 1), { stages: ['Onboard'], steps: [] });

console.log('lca-playbook-ai tests passed');
