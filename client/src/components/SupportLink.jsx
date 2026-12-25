import { Heart } from 'lucide-react';
import Link from './Link';
import { supportReady } from '../lib/support';
import { track } from '../lib/analytics';
import { tr } from '../lib/i18n';

/** Heart link to /support; renders nothing until there is a way to pay. `place` tells analytics where it was clicked. */
const SupportLink = ({ place, iconOnly = false, size = 13, className = '', onClick }) => (supportReady ? (
  <Link to="/support" className={className} title={iconOnly ? tr('Say thanks') : undefined} aria-label={iconOnly ? tr('Say thanks') : undefined}
    onClick={() => { track('support_link_clicked', { place }); onClick?.(); }}>
    <Heart size={size} aria-hidden="true" />{iconOnly ? null : <>{' '}{tr('Say thanks')}</>}
  </Link>
) : null);

export default SupportLink;
