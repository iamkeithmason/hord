-- A hidden area for tests that write pages. The app hides the scratch slug.
insert into hord.areas (slug, name, icon, position) values ('scratch', 'Scratch', 'flask', 99) on conflict do nothing;
