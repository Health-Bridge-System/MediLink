FROM node:22-alpine
WORKDIR /app
COPY package.json hl7.js emr.js server.js client.js console.html ./
ENV DATA_FILE=/data/emr.json
EXPOSE 2575 8090
CMD ["node", "server.js"]
