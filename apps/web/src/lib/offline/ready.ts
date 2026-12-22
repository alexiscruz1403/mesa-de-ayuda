'use client';

import { createContext, useContext } from 'react';

/** False while the data saved on the device is loading. */
export const OfflineReadyContext = createContext(true);
export const useOfflineReady = () => useContext(OfflineReadyContext);
