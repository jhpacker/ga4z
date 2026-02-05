cp node_modules/\@analytics-debugger/ga4mp/dist/ga4mp.umd.min.js ./assets/
cp node_modules/\@fingerprintjs/botd/dist/botd.esm.js ./assets/
cd assets
terser botd.esm.js -o botd.esm.min.js --compress --mangle
