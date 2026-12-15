export class Hl7Controller {
  constructor({ hl7Service }) {
    this.hl7Service = hl7Service;
  }

  findAll = async (req, res) => {
    res.json(await this.hl7Service.findAll(req.validated.query));
  };

  resend = async (req, res) => {
    res.json(await this.hl7Service.resend(req.validated.params.id));
  };

  resendFailed = async (req, res) => {
    res.json(await this.hl7Service.resendFailed());
  };

  replay = async (req, res) => {
    res.json(await this.hl7Service.replayAll());
  };

  queryEmr = async (req, res) => {
    res.json(await this.hl7Service.queryEmr(req.validated.params.id));
  };

  findOne = async (req, res) => {
    res.json(await this.hl7Service.findOne(req.validated.params.id));
  };
}
