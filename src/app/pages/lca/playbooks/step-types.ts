import { Tone } from '../lca-format';

export type StepType = 'Step' | 'Exit criterion' | 'Adoption criterion' | 'Prerequisite';
export const STEP_TYPES: StepType[] = ['Step', 'Prerequisite', 'Exit criterion', 'Adoption criterion'];
export const TYPE_TONE: Record<string, Tone> = {
  Step: 'blue',
  Prerequisite: 'gray',
  'Exit criterion': 'green',
  'Adoption criterion': 'amber',
};
