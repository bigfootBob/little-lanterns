import { createContext, useContext } from 'react';
import { FirebaseStore } from '../lib/data/firebaseStore';
import { BackendConfig, DataStore } from '../lib/data/types';

type StoreContextType = {
    /** Where this family's data is kept right now. */
    store: DataStore;
    config: BackendConfig;
    /** Makes another backend the active one (after sign-in / copying). */
    setBackend: (config: BackendConfig, store: DataStore) => Promise<void>;
};

export const StoreContext = createContext<StoreContextType>({
    store: new FirebaseStore(),
    config: { kind: 'cloud' },
    setBackend: async () => {},
});

export const useStore = () => useContext(StoreContext);
