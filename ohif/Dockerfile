FROM ohif/app:v3.9.2

# Bake the DICOMweb configuration into the image. The upstream OHIF entrypoint
# can then generate its compressed app-config.js file in the container.
COPY app-config.js /usr/share/nginx/html/app-config.js
