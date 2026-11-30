import { useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { MainCard } from "@/components/cards/MainCard";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { useUserManagement } from "../UserManagementContext";
import { searchAdvancedUsers } from "../api";
import {
  advancedSearchKey,
  changeSearchCriteria,
  DEFAULT_SEARCH,
  relationshipRevision,
  searchPageInfo,
} from "../search";
import type { AdvancedSearchCriteria, SearchRelationship, SearchSort } from "../types";
import { useUserQuery } from "../useUserQuery";
import { Button } from "@/components/ui/button";
import { UserListItem } from "./UserListItem";

const selectClass = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring";

export function UserSearch() {
  const management = useUserManagement();
  const { friends, presenceReady } = management;
  const [criteria, setCriteria] = useState<AdvancedSearchCriteria>({ ...DEFAULT_SEARCH });
  const key = advancedSearchKey(criteria);
  const revision = relationshipRevision(management);
  const { data, loading, error, retry } = useUserQuery(
    key, searchAdvancedUsers, 300, revision,
  );
  const info = data ? searchPageInfo(data) : null;

  function change(change: Partial<Omit<AdvancedSearchCriteria, "page">>) {
    setCriteria((current) => changeSearchCriteria(current, change));
  }

  function goToPage(page: number) {
    setCriteria((current) => ({ ...current, page }));
  }

  function reset() {
    setCriteria({ ...DEFAULT_SEARCH });
  }

  return (
    <MainCard title="Find people">
      <div className="flex flex-col gap-3">
        <Field>
          <FieldLabel htmlFor="user-search">Search by display name</FieldLabel>
          <div className="relative">
            <Search aria-hidden="true" className="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="user-search" type="search" value={criteria.search} maxLength={64}
              placeholder="Search by display name…" className="h-9 pl-8"
              onChange={(event) => change({ search: event.target.value })} />
          </div>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="user-search-relationship">Relationship</FieldLabel>
            <select id="user-search-relationship" className={selectClass}
              value={criteria.relationship}
              onChange={(event) => change({ relationship: event.target.value as SearchRelationship })}>
              <option value="all">All users</option>
              <option value="friends">Friends</option>
              <option value="none">Not connected</option>
              <option value="incoming">Incoming requests</option>
              <option value="outgoing">Outgoing requests</option>
            </select>
          </Field>
          <Field>
            <FieldLabel htmlFor="user-search-sort">Sort by</FieldLabel>
            <select id="user-search-sort" className={selectClass}
              value={criteria.sort}
              onChange={(event) => change({ sort: event.target.value as SearchSort })}>
              <option value="name_asc">Name: A–Z</option>
              <option value="name_desc">Name: Z–A</option>
              <option value="newest">Newest users</option>
              <option value="oldest">Oldest users</option>
            </select>
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-sm text-muted-foreground">
            {!key ? "Enter at least 2 characters (maximum 64, no NUL), or clear the search." :
              loading ? "Searching…" : error ? "Search unavailable." :
              info?.outOfRange ? "This page is no longer available." :
              info?.total === 0 ? "No matching users found." :
              info ? `${info.total} matching ${info.total === 1 ? "user" : "users"}` : ""}
          </p>
          <Button type="button" variant="outline" onClick={reset}>Reset search</Button>
        </div>
        {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">{error.message}<Button variant="outline" onClick={retry}>Retry</Button></div>}
        {data && info && (
          <>
            {data.items.length > 0 && (
              <ul className="divide-y">
                {data.items.map((user) => <UserListItem key={user.id} user={user} isOnline={presenceReady ? friends.find((friend) => friend.user.id === user.id)?.isOnline : undefined} />)}
              </ul>
            )}
            {info.outOfRange && (
              <Button variant="outline" onClick={() => goToPage(info.lastPage)}>
                Go to page {info.lastPage}
              </Button>
            )}
            {info.capped && <p className="text-sm text-muted-foreground">Only the first 1000 pages are accessible. Narrow your search for more specific results.</p>}
            {!info.outOfRange && info.total > 0 && (
              <nav aria-label="Search result pages" className="flex flex-wrap items-center justify-between gap-3">
                <Button variant="outline" disabled={criteria.page <= 1} onClick={() => goToPage(criteria.page - 1)}>
                  <ChevronLeft aria-hidden="true" /> Previous
                </Button>
                <span className="text-sm tabular-nums">Page {criteria.page} of {info.lastPage}</span>
                <Button variant="outline" disabled={criteria.page >= info.lastPage} onClick={() => goToPage(criteria.page + 1)}>
                  Next <ChevronRight aria-hidden="true" />
                </Button>
              </nav>
            )}
          </>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground tabular-nums">
            {info && !info.outOfRange && info.total > 0 ? `Showing ${info.first}–${info.last} of ${info.total}` : ""}
          </span>
          <div className="flex items-center gap-2">
            <label htmlFor="user-search-limit" className="text-sm">Results per page</label>
            <select id="user-search-limit" className={selectClass + " w-auto"}
              value={criteria.limit} onChange={(event) => change({ limit: Number(event.target.value) })}>
              <option value="5">5</option>
              <option value="10">10</option>
              <option value="20">20</option>
            </select>
          </div>
        </div>
      </div>
    </MainCard>
  );
}
