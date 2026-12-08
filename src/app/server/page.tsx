import { ServerForm } from '~/app/server/components/form';
import { ensureServerPanelAdmin } from '~/utils/auth';
import { createMetadata } from '~/utils/metadata';

export const metadata = createMetadata({ title: 'Servidor' });

export default async function ServerPage() {
  const user = await ensureServerPanelAdmin();

  return <ServerForm user={user} />;
}
