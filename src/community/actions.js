// The single source for the actions this game offers the hall. The catalog
// in community/hd.json repeats this list behind the SDK showcase panel;
// scripts/check-community-actions.mjs fails the check when they drift.
export const actions = [
    { id: 'ai', surface: 'game' },
    { id: 'training', surface: 'game' },
    { id: 'campaign', surface: 'game' },
    { id: 'online', surface: 'game', party: true },
];
