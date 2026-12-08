interface INavItem {
  label: string;
  href?: string;
  auth?: boolean;
  /** Só para quem pode usar o painel do servidor CS2 (CS2_PANEL_ADMIN_EMAILS). */
  serverAdmin?: boolean;
}

export default INavItem;
