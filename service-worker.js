const CACHE_NAME = 'salad-productivity-v2';
const  =[
    './',
    'index.html',
    'manifest.json',
    'style.css',
    'app.js',
    'media/Avocado.svg',
    'media/Carrot.svg',
    'media/Olive.svg',
    'media/Tomatoe.svg',
    'media/cucumber.svg',
    'media/lemon-citrina.svg',
    'media/pepper.svg',
    'media/turnip.svg',
    'media/watermelon.svg'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return cache.addAll(ASSETS);
        })
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
            );
        })
    );
});

self.addEventListener('fetch', (event) => {
    event.respondWith(
        caches.match(event.request).then((cachedResponse) => {
            return cachedResponse || fetch(event.request);
        })
    );
});
