import type { AdvancedSearchCriteria, AdvancedSearchResult, UserManagementState } from "./types";

export const MAX_SEARCH_PAGE = 1000;

export const DEFAULT_SEARCH: Readonly<AdvancedSearchCriteria> = {
  search: "",
  relationship: "all",
  sort: "name_asc",
  page: 1,
  limit: 10,
};

export function validSearchText(value: string) {
  return /^(?:[^\0]{2,64})?$/u.test(value.trim());
}

// Criteria changes always restart at the first page. Page navigation is
// independent, so a failed request can be retried without losing criteria.
export function changeSearchCriteria(
  current: AdvancedSearchCriteria,
  change: Partial<Omit<AdvancedSearchCriteria, "page">>,
): AdvancedSearchCriteria {
  return { ...current, ...change, page: 1 };
}

export function advancedSearchKey(criteria: AdvancedSearchCriteria) {
  if (!validSearchText(criteria.search)) return "";
  return new URLSearchParams({
    search: criteria.search.trim(),
    relationship: criteria.relationship,
    sort: criteria.sort,
    page: String(criteria.page),
    limit: String(criteria.limit),
  }).toString();
}

// Ignore presence-only events and snapshot order. A relationship transition
// invalidates the search after the existing provider refreshes its snapshot.
export function relationshipRevision({ friends, requests }: UserManagementState) {
  return JSON.stringify([
    friends.map(({ user }) => user.id).sort(),
    requests.incoming.map(({ user }) => user.id).sort(),
    requests.outgoing.map(({ user }) => user.id).sort(),
  ]);
}

export function searchPageInfo({ items, pagination }: AdvancedSearchResult) {
  const { page, limit, total, totalPages } = pagination;
  const lastPage = Math.max(1, Math.min(MAX_SEARCH_PAGE, totalPages));
  return {
    lastPage,
    outOfRange: page > lastPage,
    capped: totalPages > MAX_SEARCH_PAGE,
    first: items.length ? (page - 1) * limit + 1 : 0,
    last: items.length ? (page - 1) * limit + items.length : 0,
    total,
  };
}
