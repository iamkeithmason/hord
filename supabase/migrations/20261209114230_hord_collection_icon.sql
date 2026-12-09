-- Each collection carries a Phosphor duotone icon name, shown set like a stone (garnet shape, gold wire).
alter table hord.collections add column icon text not null default 'stack'
  check (icon ~ '^[a-z0-9-]{1,40}$');
update hord.collections set icon = 'push-pin' where slug = 'parked-actions';
update hord.collections set icon = 'flask' where slug = 'scratch';
