module.exports = ({appdir}) => {
  const fs = require('fs');
  const path = require('path');
  const glob = require('glob');
  const awilix = require('awilix');
  const camelCase = require('camelcase').default;
  const container = awilix.createContainer({
    injectionMode: awilix.InjectionMode.PROXY
  });
  let logfn = () => {};

  /**
   * Attempts to register single service by filename
   * ex: registerService('logger')
   * The filename is looked up in ./services folder, by suffixing the service name with .js
   *
   * @param {String} service
   */
  const registerService = service => {
    const file = service.endsWith('.js') ? service : `${service}.js`;
    if (fs.existsSync(`${appdir}/services/${file}`) && file.endsWith(".js")) {
      const name = camelCase(file.substr(0, file.length - 3));
      logfn(`loading service from ./services/${file} as "${name}" service`);
      const mod = require(`${appdir}/services/${file}`);
      if (typeof mod === 'function') {
        if (mod.toString().startsWith('function') || mod.toString().startsWith('class')) {
          container.register({
            [name]: awilix.asClass(mod, { lifetime: awilix.Lifetime.SINGLETON })
          });
        } else {
          container.register({
            [name]: awilix.asFunction(mod, { lifetime: awilix.Lifetime.SINGLETON })
          });
        }
      } else {
        container.register({
          [name]: awilix.asValue(mod, { lifetime: awilix.Lifetime.SINGLETON })
        });
      }
    }
  };

  // attempt to register logger if exists, so kernel can log messages in same format as the rest of the app
  // otherwise, fallsback to console.log
  try {
    registerService(`logger`);
    const logger = container.resolve('logger'); 
    if (logger) {
      logfn = logger.info;
    } else {
      logfn = console.log;
    }
  } catch (ex) {
    logfn = console.log;
  }

  // register appdir
  container.register({
    appdir: awilix.asValue(appdir, { lifetime: awilix.Lifetime.SINGLETON })
  });

  // register services
  fs.readdirSync(`${appdir}/services`).sort().forEach(registerService);

  // register service dependencies
  const services = new Set();
  for (let i in container.registrations) {
    const serviceName = i;
    const service = container.resolve(serviceName);
    services.add(service);
    if (service?.register) {
      const ret = service.register();
      (Array.isArray(ret) ? ret : [ret])
        .forEach(pattern => {
          glob
          .sync(pattern, {}).sort()
          .forEach(filepath => {
            if (filepath.startsWith(appdir)) {
              const extname = path.extname(filepath);
              // relative resource path
              const respath = filepath
                .slice(appdir.length) // remove appdir
                .slice(0, -extname.length) // remove file extension
                .slice(1); // remove first '/'
              // service name
              const name = camelCase(respath).replace(/\//g, '.');
              logfn(`loading ${serviceName} service dependency as "${name}"`);
              const mod = require(filepath);
              if (typeof mod === 'function') {
                if (mod.toString().startsWith('function') || mod.toString().startsWith('class')) {
                  container.register({
                    [name]: awilix.asClass(mod, { lifetime: awilix.Lifetime.SINGLETON })
                  });
                } else {
                  container.register({
                    [name]: awilix.asFunction(mod, { lifetime: awilix.Lifetime.SINGLETON })
                  });
                }
              } else {
                container.register({
                  [name]: awilix.asValue(mod, { lifetime: awilix.Lifetime.SINGLETON })
                });
              }
              container.resolve(name); 
            }
          });
        });
    }
  }

  const entrypoint = process.env.ENTRYPOINT;
  let stopping;
  const onSignal = () => stop().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
  const stop = () => stopping ??= (async () => {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    const errors = [];
    for (const service of [...services].reverse()) {
      try {
        await service?.stop?.();
      } catch (error) {
        errors.push(error);
      }
    }
    await container.dispose();
    if (errors.length) throw new AggregateError(errors, 'Backkit shutdown failed');
  })();

  if (entrypoint?.toLowerCase() === 'test') return {container, stop};

  const ready = (async () => {
    if (!entrypoint) throw Error('ENTRYPOINT must name a runnable service');
    const runnable = container.resolve(entrypoint);
    if (typeof runnable?.run !== 'function') throw Error('ENTRYPOINT must be a runnable service');
    await Promise.all([...services].map(service => service?.ready));
    return runnable.run();
  })();

  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  ready.catch(async error => {
    console.error(error);
    process.exitCode = 1;
    await onSignal();
  });
  return {container, ready, stop};
};
