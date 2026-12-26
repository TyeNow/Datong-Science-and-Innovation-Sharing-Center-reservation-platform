import { validate } from "class-validator";
import { plainToInstance } from "class-transformer";
import { LabRequestDto } from "../../src/modules/labs/dto/lab.dto";
import { CreateExperimentRequestDto } from "../../src/modules/experiment-requests/dto/experiment-request.dto";

/**
 * 「申请指导教师」必须可选。
 *
 * 学生在申请页填「课题指导教师」时经常还不知道（或暂时没有）指导教师，
 * 之前这个字段是必填，卡住了申请；后端 DTO 也要跟着放宽到选填，
 * 否则前端放开后提交仍会被校验拦下。
 */
describe("指导教师为选填", () => {
  it("实验室的 advisor_name 允许为空", async () => {
    const dto = plainToInstance(LabRequestDto, {
      name: "创新实验室一号",
      room_code: "KC-101",
      advisor_name: "",
    });
    const errors = await validate(dto as object);
    expect(errors.filter((e) => e.property === "advisor_name")).toHaveLength(0);
  });

  it("学生自主实验申请不因指导教师为空而报错", async () => {
    const dto = plainToInstance(CreateExperimentRequestDto, {
      lab_id: "00000000-0000-4000-8000-000000000001",
      date: "2026-11-06",
      period_ids: ["00000000-0000-4000-8000-000000000002"],
      title: "探究光合作用",
      description: "课题指导教师  器材 光学显微镜\n初步方案",
      client_token: "00000000-0000-4000-8000-000000000003",
    });
    const errors = await validate(dto as object);
    expect(errors).toHaveLength(0);
  });
});
