import { useStaticSearch } from "fumadocs-core/search/client";
import {
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogOverlay,
  SearchDialog as SearchDialogRoot,
} from "fumadocs-ui/components/dialog/search";
import type { SharedProps } from "fumadocs-ui/contexts/search";

/** Searches the index the prerender wrote (`routes/api/search.ts`) in the browser, because Fumadocs' own dialog asks a search server */
export default function SearchDialog(props: SharedProps) {
  const search = useStaticSearch({ from: `${import.meta.env.BASE_URL}api/search` });
  return (
    <SearchDialogRoot {...search} {...props}>
      <SearchDialogOverlay />
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        <SearchDialogList />
      </SearchDialogContent>
    </SearchDialogRoot>
  );
}
