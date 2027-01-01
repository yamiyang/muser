import { InstanceGroup } from './instance';
import { Group } from 'three';

// Index only Kinyo-owned groups. A numeric hint cannot keep an old scene
// alive. Always check the object identity at that offset before using it.
export const location = Symbol('scene offset');
export type IndexedGroup = Group & { [location]: number };

export function componentGroup(instanced = false): IndexedGroup {
  const group = (instanced ? new InstanceGroup() : new Group()) as IndexedGroup;
  group[location] = -1;
  return group;
}
