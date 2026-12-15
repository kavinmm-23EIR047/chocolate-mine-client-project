import React from 'react';
import { useSiteTheme } from '../../../context/SiteThemeContext';
import SantaSleighIntro from './SantaSleighIntro';
import DancingSanta3D from './DancingSanta3D';

/**
 * Renders the active Christmas Wonderland storefront overlays when enabled,
 * visible, and within its configured schedule period in the Admin Panel.
 */
const ChristmasThemeOverlay = () => {
  const { activeTheme, isChristmasActive, sleighReplayKey } = useSiteTheme();

  if (!isChristmasActive || !activeTheme) return null;

  const features = activeTheme.features || {};
  const showSleighIntro = features.sleighIntro !== false;
  const showDancingSanta = features.dancingSanta !== false;
  const showIntroMusic = features.introMusic !== false;

  return (
    <>
      {(showSleighIntro || showIntroMusic) && (
        <SantaSleighIntro
          replayKey={sleighReplayKey}
          showVisualSleigh={showSleighIntro}
          playMusic={showIntroMusic}
        />
      )}
      {showDancingSanta && <DancingSanta3D />}
    </>
  );
};

export default ChristmasThemeOverlay;
