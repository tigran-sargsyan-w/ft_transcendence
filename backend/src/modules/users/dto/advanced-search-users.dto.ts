import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, Matches, Max, Min } from 'class-validator';

export const SEARCH_RELATIONSHIPS = [
  'all', 'friends', 'none', 'incoming', 'outgoing',
] as const;
export type SearchRelationship = (typeof SEARCH_RELATIONSHIPS)[number];

export const SEARCH_SORTS = [
  'name_asc', 'name_desc', 'newest', 'oldest',
] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

export const MAX_SEARCH_PAGE = 1000;
export const MAX_SEARCH_LIMIT = 20;

function decimalInteger(value: unknown): unknown {
  return typeof value === 'string' && /^[1-9]\d*$/.test(value)
    ? Number(value)
    : value;
}

export class AdvancedSearchUsersDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/^(?:[^\0]{2,64})?$/u, {
    message: 'search must be empty or contain 2–64 characters without NUL',
  })
  search = '';

  @IsIn([...SEARCH_RELATIONSHIPS])
  relationship: SearchRelationship = 'all';

  @IsIn([...SEARCH_SORTS])
  sort: SearchSort = 'name_asc';

  @Transform(({ value }) => decimalInteger(value))
  @IsInt()
  @Min(1)
  @Max(MAX_SEARCH_PAGE)
  page = 1;

  @Transform(({ value }) => decimalInteger(value))
  @IsInt()
  @Min(1)
  @Max(MAX_SEARCH_LIMIT)
  limit = 10;
}
