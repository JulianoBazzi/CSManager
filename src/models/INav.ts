import type { User } from '@supabase/supabase-js';

interface INav {
  user?: User;
  isServerAdmin?: boolean;
}

export default INav;
