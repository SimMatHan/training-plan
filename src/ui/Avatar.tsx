import { Link } from 'wouter';
import { useMe } from '../lib/auth';

/** Rund forbogstav-avatar. Linker til Indstillinger. På computer står de i sidemenuen i stedet. */
export function Avatar({ name, href = '/indstillinger' }: { name: string; href?: string }) {
  return (
    <Link href={href} aria-label={`${name}: indstillinger`} className="glass-float grid size-11 place-items-center rounded-full text-[16px] font-semibold text-ink transition-transform duration-100 ease-ios active:scale-[.97] lg:hidden">
      <span aria-hidden="true">{name.trim().charAt(0).toUpperCase() || '?'}</span>
    </Link>
  );
}

/** Den indloggede brugers avatar (Indstillinger ligger bag den, ikke i fanebjælken). */
export function MeAvatar() {
  const me = useMe();
  return <Avatar name={me.user.name} />;
}
