import { useState } from "react";
import { Search } from "lucide-react";
import { MainCard } from "@/components/cards/MainCard";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { useUserManagement } from "../UserManagementContext";
import { searchUsers } from "../api";
import { useUserQuery } from "../useUserQuery";
import { Button } from "@/components/ui/button";
import { UserListItem } from "./UserListItem";

export function UserSearch() {
  const { friends, presenceReady } = useUserManagement();
  const [query, setQuery] = useState("");
  const ready = query.trim().length >= 2 && query.trim().length <= 64;
  const { data, loading, error, retry } = useUserQuery(ready ? query.trim() : "", searchUsers, 300);
  const results = data ?? [];
  return (
    <MainCard title="Find people">
      <div className="flex flex-col gap-3">
        <Field>
          <FieldLabel htmlFor="user-search">Search by display name</FieldLabel>
          <div className="relative">
            <Search aria-hidden="true" className="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="user-search" type="search" value={query} maxLength={64}
              placeholder="Search by display name…" className="h-9 pl-8"
              onChange={(event) => setQuery(event.target.value)} />
          </div>
        </Field>
        <p role="status" className="text-sm text-muted-foreground">
          {!ready ? "Enter at least 2 characters to search." : loading ? "Searching…" : error ? "Search unavailable." : results.length === 0 ? "No matching users found." : `${results.length} matching ${results.length === 1 ? "user" : "users"}`}
        </p>
        {error && <div role="alert" className="flex items-center gap-2 text-destructive">{error.message}<Button variant="outline" onClick={retry}>Retry</Button></div>}
        {ready && results.length > 0 && (
          <ul className="divide-y">
            {results.map((user) => <UserListItem key={user.id} user={user} isOnline={presenceReady ? friends.find((friend) => friend.user.id === user.id)?.isOnline : undefined} />)}
          </ul>
        )}
      </div>
    </MainCard>
  );
}
