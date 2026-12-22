import { Link } from 'wouter';
import { useMe } from '../lib/auth';

/** Rund forbogstav-avatar. Linker til Indstillinger. På computer står de i sidemenuen i stedet. */
export function Avatar({ name, href = '/indstillinger' }: { name: string; href?: string }) {
  return (
    <Link href={href} aria-label={`${name}: indstillinger`} className="grid size-11 place-items-center lg:hidden">
      <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-fill text-headline text-ink">
        {name.trim().charAt(0).toUpperCase() || '?'}
      </span>
    </Link>
  );
}

/** Den indloggede brugers avatar (Indstillinger ligger bag den, ikke i fanebjælken). */
export function MeAvatar() {
  const me = useMe();
  return <Avatar name={me.user.name} />;
}
