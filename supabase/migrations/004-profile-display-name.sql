-- Only the authenticated user's display name can be changed, never their role.
grant update(name) on public.profiles to authenticated;
create policy profiles_update_name on public.profiles for update to authenticated
using(id=auth.uid()) with check(id=auth.uid());
