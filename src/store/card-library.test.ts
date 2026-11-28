import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useCardLibrary } from './card-library.ts';

function reset() {
  useCardLibrary.setState({
    workspaceId: 'workspace-1',
    mode: 'cards',
    query: '',
    sort: 'title',
    starredOnly: false,
    groupBy: 'prop:Status',
    selected: [],
    groupFilter: null,
  });
}

test('view preferences survive workspace changes, id-bound state does not', () => {
  reset();
  useCardLibrary.getState().setMode('kanban');
  useCardLibrary.getState().setQuery('biology');
  useCardLibrary.getState().setSort('starred');
  useCardLibrary.getState().setSelected(['a', 'b']);
  useCardLibrary.getState().setGroupFilter('group-1');

  useCardLibrary.getState().syncWorkspace('workspace-1');
  let state = useCardLibrary.getState();
  assert.equal(state.mode, 'kanban');
  assert.deepEqual(state.selected, ['a', 'b']);

  useCardLibrary.getState().syncWorkspace('workspace-2');
  state = useCardLibrary.getState();
  assert.equal(state.workspaceId, 'workspace-2');
  assert.equal(state.mode, 'kanban');
  assert.equal(state.query, 'biology');
  assert.equal(state.sort, 'starred');
  assert.deepEqual(state.selected, []);
  assert.equal(state.groupFilter, null);
});

test('selection helpers toggle single and multiple cards', () => {
  reset();
  useCardLibrary.getState().toggleSelected('a');
  useCardLibrary.getState().toggleSelected('b');
  assert.deepEqual(useCardLibrary.getState().selected, ['a', 'b']);
  useCardLibrary.getState().toggleSelected('a');
  assert.deepEqual(useCardLibrary.getState().selected, ['b']);

  useCardLibrary.getState().toggleMany(['b', 'c']);
  assert.deepEqual(useCardLibrary.getState().selected.sort(), ['b', 'c']);
  useCardLibrary.getState().toggleMany(['b', 'c']);
  assert.deepEqual(useCardLibrary.getState().selected, []);
});

test('clearing filters keeps the view mode', () => {
  reset();
  useCardLibrary.getState().setMode('groups');
  useCardLibrary.getState().setQuery('x');
  useCardLibrary.getState().setStarredOnly(true);
  useCardLibrary.getState().setGroupFilter('g');
  useCardLibrary.getState().clearFilters();
  const state = useCardLibrary.getState();
  assert.equal(state.query, '');
  assert.equal(state.starredOnly, false);
  assert.equal(state.groupFilter, null);
  assert.equal(state.mode, 'groups');
});
